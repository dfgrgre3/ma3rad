/** Money helpers shared across restaurant services. */
export const minor = (value: number) => Math.round(value * 100);
export const major = (value: number | null | undefined) => Number(value || 0) / 100;
