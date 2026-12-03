/**
 * Brand aliases used when matching offers across versions and grouping waves.
 * Keys and values are compared upper-case with single spaces.
 * Add a line whenever a sheet spells a brand differently.
 */
export const BRAND_ALIASES: Record<string, string> = {
  LRP: 'LA ROCHE POSAY',
  'LA ROCHE-POSAY': 'LA ROCHE POSAY',
  'LA ROCHE - POSAY': 'LA ROCHE POSAY',
  CRV: 'CERAVE',
  'CERA VE': 'CERAVE',
  'DOLCE & GABANNA': 'DOLCE & GABBANA',
  'D&G': 'DOLCE & GABBANA',
  'L OREAL': "L'OREAL",
  LOREAL: "L'OREAL",
};

/** Words that mark a row as a staff incentive rather than a customer promotion. */
export const INCENTIVE_PREFIXES = ['INCENTIVE:', 'INCENTIVE -', 'INCENTIVE '];
