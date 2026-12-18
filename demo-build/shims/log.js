// Demo log: request lines are not printed; real errors still go to the console.
export const log = {
  info: () => {},
  warn: () => {},
  error: (msg, data) => console.error(`[demo api] ${msg}`, data || ''),
};
