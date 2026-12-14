export declare function normalizeInviteEmail(input: unknown): string | null;
export declare function inviteRefusal(input: { email: string | null; ownerEmail: string; seats: number; taken: number; ownerIsMember: boolean; alreadyInvited: boolean }): string | null;
export declare function acceptRefusal(input: { invite: { inviteEmail: string } | null; userEmail: string; userIsOwnerOfTeam: boolean; userIsMember: boolean }): string | null;
