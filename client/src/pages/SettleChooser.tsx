import { localToday, monthOf } from "@shared/dates";
import type { Sheet } from "@shared/types";
import { useApi } from "../api";
import { Icon, LoadError, Loading, SheetRow } from "../components";
import { Link, Redirect } from "../router";

/** "Chọn sổ": the sheets that are not settled, when Home's "Thanh toán" has more than one to open. */
export function SettleChooser() {
  const month = monthOf(localToday());
  const sheetsRes = useApi<{ sheets: Sheet[] }>(`/api/sheets?month=${month}`);
  if (sheetsRes.error) return <LoadError error={sheetsRes.error} reload={sheetsRes.reload} />;
  if (!sheetsRes.data) return <Loading full />;

  // Already in activity order from the server.
  const sheets = sheetsRes.data.sheets.filter((s) => !s.settled);
  if (sheets.length === 0) return <Redirect to="/" />;
  if (sheets.length === 1) return <Redirect to={`/sheets/${encodeURIComponent(sheets[0]!.id)}/settle`} />;

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href="/" aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Chọn sổ</h1>
      </div>
      <ul className="sheet-list">
        {sheets.map((s) => (
          <li key={s.id}>
            <SheetRow sheet={s} href={`/sheets/${encodeURIComponent(s.id)}/settle`} />
          </li>
        ))}
      </ul>
    </main>
  );
}
