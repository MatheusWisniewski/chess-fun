import type {
  FamilyMemberStats,
  MatchAction,
  MatchConfig,
  MatchState,
  MatchSummary,
  ThemeId,
} from '../../shared/types';

export interface CreateMatchInput {
  config: MatchConfig;
  whiteName: string;
  blackName?: string;
  whiteTheme: ThemeId;
  blackTheme?: ThemeId;
  spectatable?: boolean;
}

export interface CreateMatchResponse {
  match: MatchState;
  inviteToken?: string;
  shortCode?: string;
}

export interface MatchPort {
  readonly mode: 'local' | 'firebase';
  createMatch(input: CreateMatchInput): Promise<CreateMatchResponse>;
  joinMatch(inviteToken: string, displayName: string, themeId: ThemeId): Promise<MatchState>;
  submitAction(matchId: string, actorUid: string, action: MatchAction): Promise<MatchState>;
  rematch(previousMatchId: string): Promise<MatchState>;
  subscribeMatch(matchId: string, onUpdate: (state: MatchState) => void): () => void;
  getLeaderboard(): Promise<FamilyMemberStats[]>;
  getHistory(): Promise<MatchSummary[]>;
}
