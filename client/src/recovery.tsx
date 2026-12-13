import { Component, type ErrorInfo, type ReactNode } from "react";
import { deviceDeletePrefix } from "./device";

// Spec 023: a page that fails while rendering shows a way out instead of a white screen.

/**
 * Deletes what the device keeps that can break a start: the stored page answers (spec 004), the
 * service worker's caches and the service worker. The user, pending expenses and the last sync stay.
 */
async function clearDeviceCopies() {
  await deviceDeletePrefix("r|");
  if ("caches" in window) for (const key of await caches.keys()) await caches.delete(key);
  if ("serviceWorker" in navigator) {
    for (const reg of await navigator.serviceWorker.getRegistrations()) await reg.unregister();
  }
}

const openHome = () => window.location.replace("/");

export class Recovery extends Component<{ children: ReactNode }, { error: Error | null; busy: boolean }> {
  state = { error: null as Error | null, busy: false };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  private clear = () => {
    this.setState({ busy: true });
    void clearDeviceCopies().catch(() => {}).finally(openHome);
  };

  render() {
    const { error, busy } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="screen recovery">
        <h1>Spendship gặp lỗi</h1>
        <p>
          Ứng dụng không mở được trang này. Hãy tải lại. Nếu vẫn lỗi, xóa dữ liệu tạm trên thiết bị này: khoản chi chờ
          đồng bộ vẫn được giữ.
        </p>
        <details>
          <summary>Chi tiết lỗi</summary>
          <pre>{`${error.name}: ${error.message}\n${error.stack ?? ""}`}</pre>
        </details>
        <button className="btn primary" type="button" onClick={openHome} disabled={busy}>
          Tải lại
        </button>
        <button className="btn outline" type="button" onClick={this.clear} disabled={busy}>
          Xóa dữ liệu tạm và tải lại
        </button>
      </main>
    );
  }
}
