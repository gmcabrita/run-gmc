export const LETTERBOXD_USERNAMES = ["gmcabrita", "rafaider"] as const;

export type LetterboxdUsername = (typeof LETTERBOXD_USERNAMES)[number];
