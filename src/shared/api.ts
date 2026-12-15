import type { BoardJson } from './serialize.ts';
import type { District } from './districts.ts';

/** What a player did on one night. Stored once per player per night; the first result is final. */
export type NightResult = {
  readonly date: string;
  /** Mirror turns in the recorded run. */
  readonly taps: number;
  readonly par: number;
  readonly sparks: 1 | 2 | 3;
  readonly resets: number;
  readonly hints: number;
  /** Stop number of the last lamp that lit, worked out by the server from the final beam. */
  readonly lastStop: number;
};

/** The run so far: mirrors toggled in order since the last reset. */
export type Progress = {
  readonly moves: readonly number[];
  readonly resets: number;
  readonly hints: number;
};

export type Run = Progress & { readonly date: string };

export type Session = {
  /** UTC day the server is on. */
  readonly today: string;
  /** Id of the post the player is on, when there is one; keys guest progress on the device. */
  readonly postId: string | null;
  /** UTC day of the post's night; older posts stay playable as archive nights. */
  readonly date: string;
  readonly night: number;
  readonly isTonight: boolean;
  readonly townName: string;
  /** Where to report a problem: a message to the moderators of this subreddit. */
  readonly supportUrl: string | null;
  readonly district: District;
  /** Votes that chose tonight's district; all zero when the default rotation was used. */
  readonly districtVotes: Readonly<Record<District, number>>;
  readonly puzzle: { readonly board: BoardJson; readonly par: number };
  readonly viewer:
    | { readonly loggedIn: false }
    | {
        readonly loggedIn: true;
        readonly username: string;
        readonly snoovatar: string;
      };
  readonly player: null | {
    readonly result: NightResult | null;
    readonly progress: Progress | null;
    readonly streak: number;
    readonly bestStreak: number;
    readonly nights: number;
    readonly perfect: number;
    readonly shared: boolean;
    readonly vote: District | null;
  };
  readonly community: {
    /** Players who lit this night's town. */
    readonly lit: number;
    /** Of those, how many needed exactly par turns. */
    readonly onPar: number;
    /** Number of players per turn count, keyed by the count as a string. */
    readonly taps: Readonly<Record<string, number>>;
    /** Votes cast so far for tomorrow's district. */
    readonly votes: Readonly<Record<District, number>>;
  };
};

export type CompleteResponse = {
  readonly result: NightResult;
  /** True when this call recorded the result; false when a result already existed. */
  readonly recorded: boolean;
  readonly streak: number;
  readonly bestStreak: number;
};

export type VoteResponse = {
  readonly votes: Readonly<Record<District, number>>;
  readonly vote: District;
};

export type ApiError = { readonly error: string };
