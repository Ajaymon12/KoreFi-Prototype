// Feature requests as Linear issues. LINEAR_API_KEY is a personal or workspace key (Linear → Settings → Security &
// access); LINEAR_TEAM is the team's short key, like KOR, and can be left out when there's only one team. Server only.

import { apiFetch, errorIn } from "./apiCalls";

export class LinearError extends Error {}
export const linearConfigured = () => !!process.env.LINEAR_API_KEY?.trim();

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await apiFetch({ service: "linear", op: query.startsWith("mutation") ? "Create an issue" : "Find the team", check: (b) => errorIn(b) || null }, "https://api.linear.app/graphql", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/json", Authorization: process.env.LINEAR_API_KEY!.trim() },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: { message: string }[] } | null;
  if (!res.ok || !body?.data || body.errors?.length) throw new LinearError(`Linear ${res.status}: ${body?.errors?.[0]?.message ?? "no answer"}`);
  return body.data;
}

async function teamId(): Promise<string> {
  const { teams } = await gql<{ teams: { nodes: { id: string; key: string }[] } }>("query { teams(first: 100) { nodes { id key } } }", {});
  const want = process.env.LINEAR_TEAM?.trim().toLowerCase();
  const team = want ? teams.nodes.find((t) => t.key.toLowerCase() === want) : teams.nodes.length === 1 ? teams.nodes[0] : undefined;
  if (!team) throw new LinearError(want ? `No Linear team has the key ${want.toUpperCase()}.` : "LINEAR_TEAM isn't set, and there's more than one team.");
  return team.id;
}

export async function createIssue(title: string, description: string): Promise<{ identifier: string; url: string }> {
  const { issueCreate: r } = await gql<{ issueCreate: { success: boolean; issue: { identifier: string; url: string } | null } }>("mutation ($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }", { input: { teamId: await teamId(), title, description } });
  if (!r.success || !r.issue) throw new LinearError("Linear didn't create the issue.");
  return r.issue;
}
