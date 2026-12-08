// Spec 010: the notification list, marking read, and Web Push on this device.
import type { Notice } from "@shared/notifications";
import type { ExpenseDetail } from "@shared/types";
import { api, refreshAll, useApi } from "./api";
import { navigate } from "./router";
import { isChange, usePending, type PendingChange } from "./sync";

export type NoticeList = { items: Notice[]; unread: number };

export const NOTICES_PATH = "/api/notifications";

export function useNotices() {
  return useApi<NoticeList>(NOTICES_PATH);
}

/** Changes on this device waiting for "Xử lý xung đột" (spec 011); they count as unread notifications. */
export type Conflict = PendingChange & { conflict: ExpenseDetail };
export function useConflicts(): Conflict[] {
  return usePending().filter((p): p is Conflict => isChange(p) && !!p.conflict);
}

/** The bell's and the "Chưa đọc" tab's count: unread notifications plus local conflicts. */
export function unreadCount(list: NoticeList | null, conflicts: readonly unknown[]): number {
  return (list?.unread ?? 0) + conflicts.length;
}

/** Marks notifications read. Offline it does nothing; the item opens anyway. */
export async function markRead(body: { ids: string[] } | { all: true }) {
  try {
    await api("/api/notifications/read", { method: "POST", body });
    refreshAll();
  } catch {
    // No connection: they stay unread until the user opens them again.
  }
}

/** Messages from the service worker: a push arrived (refresh), or a tapped push opens a page. */
export function listenToServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: string; url?: string } | null;
    if (data?.type === "spendship:notice") refreshAll();
    if (data?.type === "spendship:open" && typeof data.url === "string" && data.url.startsWith("/")) {
      refreshAll();
      navigate(data.url);
    }
  });
}

/** Where Web Push stands on this device. */
export type PushState = "on" | "off" | "denied" | "ios-install" | "unsupported";

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isInstalled(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return "serviceWorker" in navigator ? navigator.serviceWorker.getRegistration() : undefined;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

function supported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIos() && !isInstalled() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (!(await registration())) return "unsupported";
  return (await currentSubscription()) && Notification.permission === "granted" ? "on" : "off";
}

function subscriptionBody(sub: PushSubscription) {
  const json = sub.toJSON();
  return { endpoint: json.endpoint, keys: json.keys };
}

/** Tells the server about this device's subscription again (it may have been dropped after a failed push). */
export async function resendSubscription() {
  const sub = await currentSubscription();
  if (sub) await api("/api/push/subscription", { method: "PUT", body: subscriptionBody(sub) }).catch(() => {});
}

/**
 * Turns push on. The permission question is asked first, straight from the tap: iOS refuses it
 * after anything else was awaited.
 */
export async function enablePush(): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  if (!reg) return "unsupported";
  const { key } = await api<{ key: string }>("/api/push/key");
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  await api("/api/push/subscription", { method: "PUT", body: subscriptionBody(sub) });
  return "on";
}

/** Turns push off on this device: the server forgets the subscription and the browser drops it. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/api/push/subscription", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
