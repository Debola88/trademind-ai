// Team rules shared by the server and the pages: who may invite whom.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeInviteEmail(input) {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  return email.length >= 3 && email.length <= 254 && EMAIL.test(email) ? email : null;
}

/**
 * Why an invite cannot be sent, or null.
 * `seats` is the owner's plan limit; `taken` counts members plus open invites.
 */
export function inviteRefusal({ email, ownerEmail, seats, taken, ownerIsMember, alreadyInvited }) {
  if (!email) return "Enter a valid email address.";
  if (ownerIsMember) return "You are a member of another team, so you cannot invite people to your own.";
  if (email === String(ownerEmail).toLowerCase()) return "That is your own email address.";
  if (seats <= 0) return "Your plan does not include team seats.";
  if (alreadyInvited) return null; // re-sending an open invite does not use another seat
  if (taken >= seats) return `All ${seats} team seats are in use. Remove a member or cancel an invite first.`;
  return null;
}

/** Why a signed-in person cannot accept an invite, or null. */
export function acceptRefusal({ invite, userEmail, userIsOwnerOfTeam, userIsMember }) {
  if (!invite) return "This invite link is not valid. Ask for a new one.";
  if (String(userEmail).toLowerCase() !== invite.inviteEmail.toLowerCase()) {
    return `This invite was sent to ${invite.inviteEmail}. Sign in with that address to accept it.`;
  }
  if (userIsMember) return "You are already in a team. Leave it first to join another.";
  if (userIsOwnerOfTeam) return "You have a team of your own with members, so you cannot join another.";
  return null;
}
