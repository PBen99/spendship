// Spec 019: the friends list, shared by the "Bạn bè" page and the navigation count.
import type { FriendsList, RelationState } from "@shared/friends";
import { api, ApiError, failureText, refreshAll, useApi } from "./api";

export const FRIENDS_PATH = "/api/friends";

export function useFriends() {
  return useApi<FriendsList>(FRIENDS_PATH);
}

/** What a failed friend action says. */
export function friendFailure(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return "Bạn đã gửi quá nhiều lời mời hôm nay. Hãy thử lại vào ngày mai.";
    if (err.status === 409) return "Lời mời này không còn nữa.";
    if (err.status === 404) return "Không tìm thấy người dùng này.";
  }
  return failureText(err);
}

/**
 * Why a friend could not be invited into a sheet (spec 022), read from the server's error code; null
 * for any other failure.
 */
export function inviteRefusal(err: unknown, friendName: string): string | null {
  if (!(err instanceof ApiError)) return null;
  const code = err.data?.error;
  if (code === "not_friend") return "Người này không còn là bạn bè của bạn.";
  if (code === "member" || code === "invited") return `${friendName} đã có trong sổ.`;
  return null;
}

const enc = encodeURIComponent;

/** "Kết bạn" (or "Chấp nhận" from search and suggestions): the new state. */
export async function sendRequest(userId: string): Promise<RelationState> {
  const { state } = await api<{ state: RelationState }>("/api/friends/requests", { method: "POST", body: { userId } });
  refreshAll();
  return state;
}

/** Runs a friend action, then refreshes every list on screen. */
async function act(path: string, method: string, body?: unknown): Promise<void> {
  await api(path, { method, body });
  refreshAll();
}

export const acceptRequest = (userId: string) => act(`/api/friends/requests/${enc(userId)}/accept`, "POST");
export const declineRequest = (userId: string) => act(`/api/friends/requests/${enc(userId)}/decline`, "POST");
export const withdrawRequest = (userId: string) => act(`/api/friends/requests/${enc(userId)}`, "DELETE");
export const unfriend = (userId: string) => act(`/api/friends/${enc(userId)}`, "DELETE");
export const hideSuggestion = (userId: string) => act("/api/friends/hidden", "POST", { userId });
export const block = (userId: string) => act("/api/blocks", "POST", { userId });
export const unblock = (userId: string) => act(`/api/blocks/${enc(userId)}`, "DELETE");

/** Spec 022: "Tham gia" on an invite into a sheet; the sheet's id. */
export async function joinSheet(token: string, participantId: string): Promise<string> {
  const { sheetId } = await api<{ sheetId: string }>(`/api/invites/${enc(token)}/claim`, { method: "POST", body: { participantId } });
  refreshAll();
  return sheetId;
}

export const declineSheet = (token: string) => act(`/api/invites/${enc(token)}/decline`, "POST");
