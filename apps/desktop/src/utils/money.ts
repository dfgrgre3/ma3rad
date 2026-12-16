// Shim: the pure money rules now live in @ceramisys/domain (packages/domain).
// Storage convention (migration 213_money_minor_units): financial columns are
// INTEGER piastres; app code works in major units at the SQL boundary — see
// the domain package header. This file re-exports so existing imports
// (`../../utils/money`, `@/utils/money`) keep working unchanged.
export {
  MAJOR_UNITS_PER_MINOR,
  toPiastres,
  fromPiastres,
  roundMoney,
  addMoney,
  subMoney,
  mulMoney,
  pctOf,
  allocateMoney,
  formatMoney,
  unscaleMoneyRow,
} from '@ceramisys/domain';
