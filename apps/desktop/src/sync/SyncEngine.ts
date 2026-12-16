import { OutboxRepository } from './OutboxRepository.ts';
import { InboxRepository } from './InboxRepository.ts';
import { PushChangesService } from './PushChangesService.ts';
import { PullChangesService } from './PullChangesService.ts';
import { CursorManager } from './CursorManager.ts';
import { SyncHealthMonitor } from './SyncHealthMonitor.ts';
import { RetryScheduler } from './RetryScheduler.ts';
import { SyncAuditLogger } from './SyncAuditLogger.ts';
import { EventDispatcher } from './PullChangesService.ts';
import { EventValidator } from './EventValidator.ts';
import { SyncPolicyService } from './SyncPolicyService.ts';
import { SyncStatusService } from './SyncStatusService.ts';
import { MasterDataSyncService } from './MasterDataSyncService.ts';
import type { SyncTransport, SyncStatus } from '../types/sync/index.ts';

export class SyncEngine {
  public outbox: OutboxRepository;
  public inbox: InboxRepository;
  public cursor: CursorManager;
  public push: PushChangesService;
  public pull: PullChangesService;
  public health: SyncHealthMonitor;
  public retry: RetryScheduler;
  public audit: SyncAuditLogger;
  public dispatcher: EventDispatcher;
  private transport?: SyncTransport;
  private scope: string;
  private activeCycle: Promise<void> | null = null;
  private static readonly MAX_PULL_PAGES = 50;
  private static readonly MAX_SNAPSHOT_PAGES = 200;
  private lastErrorLogAt = 0;
  constructor(opts?: { scope?: string; transport?: SyncTransport }) {
    this.outbox = new OutboxRepository();
    this.inbox = new InboxRepository();
    this.cursor = new CursorManager();
    this.dispatcher = new EventDispatcher();
    this.pull = new PullChangesService(this.inbox, new EventValidator(), this.dispatcher);
    this.health = new SyncHealthMonitor(this.outbox);
    this.retry = new RetryScheduler();
    this.audit = new SyncAuditLogger();
    this.scope = opts?.scope || 'default';
    this.transport = opts?.transport;
    this.push = new PushChangesService(this.outbox, this.transport);
  }
  setTransport(transport: SyncTransport): void {
    this.transport = transport;
    this.push = new PushChangesService(this.outbox, transport);
  }
  enqueueChange(input: any): string {
    const id = this.outbox.enqueue(input);
    this.audit.log({ branchId: input.branchId, action: 'ENQUEUE', details: { eventId: id, entityType: input.entityType } });
    return id;
  }
  runCycle(): Promise<void> {
    if (this.activeCycle) return this.activeCycle;
    this.activeCycle = this.executeCycle().finally(() => {
      this.activeCycle = null;
    });
    return this.activeCycle;
  }

  private async executeCycle(): Promise<void> {
    let pullError: unknown = null;
    let bootstrapError: unknown = null;
    try {
      this.outbox.recoverInFlight();
      if (!this.transport) throw new Error('No sync transport configured');
      // Incoming problems must never hold local changes hostage: a bad remote
      // event is reported, but the outbox is still pushed below.
      try {
        await this.pullAll();
      } catch (error) {
        pullError = error;
      }
      const masterData = new MasterDataSyncService();
      try {
        await masterData.runScheduledBootstrapBatch();
      } catch (error) {
        bootstrapError = error;
      }
      await this.push.pushOnce();
      masterData.refreshBootstrapPublicationStatus();
      if (pullError) throw pullError;
      if (bootstrapError) throw bootstrapError;
      this.health.setConnected(true);
      this.health.setLastSuccess(new Date().toISOString());
      this.health.setLastError(null);
      // Record the successful contact so the sync center can show per-branch
      // presence and "last contact" without querying the transport.
      const identity = SyncPolicyService.currentIdentity();
      if (identity) {
        try {
          new SyncStatusService().touchBranch(identity.branchId);
        } catch { /* status bookkeeping must never break a sync cycle */ }
      }
    } catch (error) {
      this.health.setConnected(false);
      this.health.setLastError(error instanceof Error ? error.message : String(error));
      if (Date.now() - this.lastErrorLogAt >= 60000) {
        this.lastErrorLogAt = Date.now();
        console.error('Synchronization cycle failed:', error);
      }
    }
  }

  /**
   * Drains the remote feed page by page (bounded) so a device that was offline
   * or is brand new converges in one cycle instead of 100 events per interval.
   * The cursor only moves after a page applied cleanly.
   */
  private async pullAll(): Promise<void> {
    const transport = this.transport as SyncTransport;
    const queuedIncoming = await this.pull.applyIncoming(this.inbox.listPending(100));
    if (queuedIncoming.failed > 0) {
      throw new Error(`${queuedIncoming.failed} queued sync event(s) could not be applied`);
    }
    const pageSize = 100;
    if (this.cursor.getCursor(this.scope) === null && transport.pullSnapshot) {
      if (!(await this.bootstrapFromSnapshot(transport))) return; // resume next cycle
    }
    for (let page = 0; page < SyncEngine.MAX_PULL_PAGES; page++) {
      const cursor = this.cursor.getCursor(this.scope);
      const pulled = await transport.pullEvents(this.scope, cursor, pageSize);
      const result = await this.pull.applyIncoming(pulled.events);
      if (result.failed > 0) throw new Error(`${result.failed} incoming sync event(s) could not be applied`);
      if (pulled.nextCursor === null) return;
      this.cursor.setCursor(this.scope, pulled.nextCursor);
      const more = pulled.hasMore ?? pulled.events.length >= pageSize;
      if (!more || pulled.nextCursor === cursor) return;
    }
  }
  /**
   * A device with no cursor has never synced: instead of replaying the whole
   * event history it applies the latest state of every entity (pinned to a
   * high-water mark), then resumes the incremental feed from that mark.
   * Progress is persisted so an interrupted bootstrap resumes where it stopped.
   */
  private async bootstrapFromSnapshot(transport: SyncTransport): Promise<boolean> {
    const stateScope = `${this.scope}::snapshot`;
    let state: { pin: string | null; cursor: string | null } = { pin: null, cursor: null };
    const saved = this.cursor.getCursor(stateScope);
    if (saved) {
      try { state = { ...state, ...JSON.parse(saved) }; } catch { /* restart the snapshot */ }
    }
    for (let page = 0; page < SyncEngine.MAX_SNAPSHOT_PAGES; page++) {
      const result = await transport.pullSnapshot!(this.scope, state.cursor, state.pin, 100);
      if (result === null) return true; // server has no snapshot support: replay the event log
      const applied = await this.pull.applyIncoming(result.events);
      if (applied.failed > 0) throw new Error(`${applied.failed} snapshot event(s) could not be applied`);
      state = { pin: result.pin, cursor: result.nextCursor };
      if (!result.hasMore) {
        this.cursor.setCursor(this.scope, result.pin);
        this.cursor.resetCursor(stateScope);
        return true;
      }
      this.cursor.setCursor(stateScope, JSON.stringify(state));
    }
    return false;
  }

  async pullOnceRemote(scope?: string): Promise<{ applied: number; duplicates: number; failed: number }> {
    if (!this.transport) throw new Error('No transport');
    const s = scope || this.scope;
    const queuedIncoming = await this.pull.applyIncoming(this.inbox.listPending(100));
    if (queuedIncoming.failed > 0) {
      throw new Error(`${queuedIncoming.failed} queued sync event(s) could not be applied`);
    }
    const cursor = this.cursor.getCursor(s);
    const pulled = await this.transport.pullEvents(s, cursor, 100);
    const res = await this.pull.applyIncoming(pulled.events);
    if (res.failed === 0 && pulled.nextCursor !== null) this.cursor.setCursor(s, pulled.nextCursor);
    return res;
  }
  status(): SyncStatus { return this.health.status(); }
}
