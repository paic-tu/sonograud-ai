/** Keeps a number and its unit in order inside Arabic text ("95%", never "%95"). */
const isolate = (text: string) => `\u2066${text}\u2069`;

/** A score that is already 0 to 100. */
export const score = (value: number, digits = 0) => isolate(`${value.toFixed(digits)}%`);
/** 0.951 becomes "95%"; one decimal place when asked. */
export const percent = (share: number, digits = 0) => score(share * 100, digits);
export const milliseconds = (value: number) => isolate(`${Math.round(value)} ms`);

/** Rates below 1 need two decimals to stay readable. */
export const rate = (value: number) => value.toFixed(value < 1 ? 2 : 1);

export const hourName = (hour: number) => `الساعة ${hour}`;
