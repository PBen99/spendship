import { describe, expect, it } from "vitest";
import { makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
const valid = { bankBin: "970436", accountNumber: "0123 4567 89", accountName: "Trần Linh" };
const read = async (c: Client) => ((await (await c.get("/api/me/payment-info")).json()) as Json).paymentInfo;

describe("payment info API", () => {
  it("adds, changes and removes the user's bank account", async () => {
    const client = await signedIn();
    expect(await read(client)).toBeNull();

    const put = await client.request("/api/me/payment-info", { method: "PUT", body: valid });
    expect(put.status).toBe(200);
    const saved = { bankBin: "970436", bankName: "Vietcombank", accountNumber: "0123456789", accountName: "TRAN LINH" };
    expect(((await put.json()) as Json).paymentInfo).toEqual(saved);
    expect(await read(client)).toEqual(saved);

    const bad = await client.request("/api/me/payment-info", {
      method: "PUT",
      body: { bankBin: "x", accountNumber: "12", accountName: "" },
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      errors: { bankBin: "Chọn ngân hàng.", accountNumber: "Số tài khoản gồm 6–19 chữ số.", accountName: "Nhập tên chủ tài khoản." },
    });
    expect(await read(client)).toEqual(saved);

    await client.request("/api/me/payment-info", { method: "PUT", body: { ...valid, bankBin: "970422" } });
    expect(await read(client)).toMatchObject({ bankBin: "970422", bankName: "MBBank" });

    expect((await client.delete("/api/me/payment-info")).status).toBe(204);
    expect(await read(client)).toBeNull();
  });

  it("is private to its user", async () => {
    const db = freshDb();
    const owner = await signedIn("linh.tran", db);
    const other = await signedIn("other.two", db);
    await owner.request("/api/me/payment-info", { method: "PUT", body: valid });
    expect(await read(other)).toBeNull();
    expect((await other.delete("/api/me/payment-info")).status).toBe(204);
    expect(await read(owner)).not.toBeNull();
  });

  it("needs a session", async () => {
    expect((await makeClient().get("/api/me/payment-info")).status).toBe(401);
  });
});
