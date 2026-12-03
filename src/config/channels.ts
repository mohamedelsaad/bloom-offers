/**
 * Branch / channel configuration.
 *
 * Every value found in the "Branch" column of a promo sheet is matched against
 * these rules from top to bottom; the first rule that matches wins. Edit this
 * file (and redeploy) when management starts using a new wording.
 *
 * group        -> which filter bucket the offer appears in
 * needsShopify -> whether the offer goes into the Shopify action queue,
 *                 the "Needs Shopify action" filter and the monthly report.
 *
 * Decision (Dec 2026): All Branches and Online offers need Shopify work;
 * offers limited to in-store, a booth or one named branch do not.
 */
export type ChannelGroup = 'online' | 'all_branches' | 'in_store';

export interface ChannelRule {
  code: string;
  label: string;
  group: ChannelGroup;
  needsShopify: boolean;
  /** Exact strings (compared after upper-casing and collapsing spaces) or regexes. */
  match: Array<string | RegExp>;
}

export const CHANNEL_RULES: ChannelRule[] = [
  {
    code: 'ONLINE_INSTASHOP',
    label: 'Online + Instashop',
    group: 'online',
    needsShopify: true,
    match: ['ONLINE + INSTASHOP', /^(ONLINE|E-?COMMERCE|WEBSITE)\s*(\+|&|AND)\s*INSTA\s?SHOP/],
  },
  {
    code: 'ONLINE_ONLY',
    label: 'Online only',
    group: 'online',
    needsShopify: true,
    match: ['ONLINE ONLY', 'ONLINE', 'E-COMMERCE', 'ECOMMERCE', 'WEBSITE', 'WEBSITE ONLY', /^ONLINE\b/, /^E-?COMMERCE\b/],
  },
  {
    code: 'ALL_BRANCHES_INSTASHOP',
    label: 'All branches + Instashop',
    group: 'all_branches',
    needsShopify: true,
    match: ['ALL BRANCHES + INSTASHOP', /^ALL( BRANCHES)?\s*(\+|&|AND)\s*INSTA\s?SHOP/],
  },
  {
    code: 'ALL_BRANCHES',
    label: 'All branches',
    group: 'all_branches',
    needsShopify: true,
    match: ['ALL BRANCHES', 'ALL', 'ALL STORES', 'ALL CHANNELS', /^ALL\b/],
  },
  {
    code: 'IN_STORE_ONLY',
    label: 'In-store only',
    group: 'in_store',
    needsShopify: false,
    match: ['IN-STORE ONLY', 'IN STORE ONLY', 'INSTORE ONLY', 'IN-STORE', 'BRANCHES ONLY', /^IN-?\s?STORE\b/],
  },
  {
    code: 'BOOTH_ONLY',
    label: 'Booth only',
    group: 'in_store',
    needsShopify: false,
    match: ['BOOTH ONLY', /\bBOOTH\b/],
  },
];

/**
 * Any value shaped like "<NAME> ONLY" that did not match a rule above is treated
 * as a single physical branch (e.g. "ALMAZA ONLY"): in-store group, no Shopify action.
 */
export const SINGLE_BRANCH_PATTERN = /^([A-Z0-9][A-Z0-9 .'-]*?)\s+(BRANCH\s+)?ONLY$/;

/** Values that match nothing: shown with a warning and kept in the Shopify queue so nothing is missed. */
export const UNKNOWN_CHANNEL_NEEDS_SHOPIFY = true;

export const CHANNEL_GROUP_LABELS: Record<ChannelGroup, string> = {
  online: 'Online only',
  all_branches: 'All branches',
  in_store: 'In-store only',
};

/** Colours used for calendar bars and badges, one per group. */
export const CHANNEL_GROUP_COLORS: Record<ChannelGroup, { bg: string; border: string; text: string }> = {
  online: { bg: '#e6f4ea', border: '#2e7d32', text: '#1b5e20' },
  all_branches: { bg: '#e3f2fd', border: '#1565c0', text: '#0d47a1' },
  in_store: { bg: '#f3e8fd', border: '#6a1b9a', text: '#4a148c' },
};
