let authenticatedUser = {
  id: "66949a73-08c2-4e6c-b599-e5ef05a82cf7",
  email: "test@example.com",
};

export function setTestAuthenticatedUser(user) {
  authenticatedUser = user;
}

export async function getAuthenticatedUser() {
  return authenticatedUser;
}

export function unauthorizedResponse() {
  return Response.json({ error: "Sign in is required." }, { status: 401 });
}
