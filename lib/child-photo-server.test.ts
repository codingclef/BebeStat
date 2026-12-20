import { describe,it,expect,vi } from "vitest";
import sharp from "sharp";
import { CHILD_PHOTO_EXPECTED_GENERATION, CHILD_PHOTO_GENERATION } from "./child-photo";
import { handleChildPhoto, photoScope, type ChildPhotoBackend } from "./child-photo-server";
const fixture = photoScope("20000000-1111-4111-8111-111111111111","30000000-1111-4111-8111-111111111111")!;
const byte = async (size=256) => new Uint8Array(await sharp({ create: { width:size,height:size,channels:3,background:"#55aabe" } }).withMetadata({ exif: { IFD0:{ Artist:"test-fixture" } } }).jpeg().toBuffer());
const url = "https://example.test/api/child-photo";
const request = (method: string, token: string | null = "test", body?: BodyInit, generation: string | null = "11") =>
  new Request(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "image/jpeg" } : {}),
      ...(generation ? { [CHILD_PHOTO_EXPECTED_GENERATION]: generation } : {}),
    },
    body,
  });
function fake(can_edit=true) {
  return {
    verify:vi.fn(async()=> "synthetic-user"),
    view: vi.fn<ChildPhotoBackend["view"]>(async () => ({ revision: "synthetic-rev", can_edit, generation: "11" })),
    reserve:vi.fn(async()=> "new-rev"),
    beginUpload: vi.fn(async () => undefined),
    upload:vi.fn(async()=>undefined),
    publish:vi.fn(async()=>undefined),
    download:vi.fn(async()=>new Blob([Uint8Array.from([255,216,255,217])],{type:"image/jpeg"})),
    clear:vi.fn(async()=>undefined),
  } satisfies ChildPhotoBackend;
}
describe("family photo authenticated route",()=>{
  it("rejects requests without verified auth before storage",async()=>{
    const b=fake();
    expect((await handleChildPhoto(request("GET",null),fixture,b)).status).toBe(401);
    expect(b.verify).not.toHaveBeenCalled();
    expect(b.download).not.toHaveBeenCalled();
  });
  it("allows family members to read but not save or delete; forbids caching",async()=>{
    const b=fake(false);
    const r=await handleChildPhoto(request("GET"),fixture,b);
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toContain("private, no-store");
    expect(r.headers.get("Vary")).toBe("Authorization");
    expect((await handleChildPhoto(request("DELETE"),fixture,b)).status).toBe(403);
    expect((await handleChildPhoto(request("PUT","test",await byte()),fixture,b)).status).toBe(403);
    expect(b.clear).not.toHaveBeenCalled();expect(b.reserve).not.toHaveBeenCalled();
  });
  it("discards already-downloaded bytes after a concurrent authorized replacement",async()=>{
    const b=fake(false);
    b.view.mockResolvedValueOnce({revision:"synthetic-rev",can_edit:false,generation:"11"});
    b.view.mockResolvedValueOnce({revision:"new-rev",can_edit:false,generation:"12"});
    const r=await handleChildPhoto(request("GET"),fixture,b);
    expect(r.status).toBe(409);expect((await r.arrayBuffer()).byteLength).toBe(0);
    expect(r.headers.get("Cache-Control")).toContain("no-store");
  });
  it("discards downloaded bytes when membership disappears during Storage IO", async () => {
    const backend = fake(false);
    backend.view.mockResolvedValueOnce({ revision: "synthetic-rev", can_edit: false, generation: "11" });
    backend.view.mockResolvedValueOnce(null);
    const response = await handleChildPhoto(request("GET"), fixture, backend);
    expect(response.status).toBe(403);
    expect((await response.arrayBuffer()).byteLength).toBe(0);
  });
  it("re-encodes only small 256px JPEG, dropping original metadata",async()=>{
    const b=fake();
    const r=await handleChildPhoto(request("PUT","test",await byte()),fixture,b);
    expect(r.status).toBe(204);
    const uploaded=b.upload.mock.calls[0] as unknown as [unknown,unknown,Uint8Array];
    const m=await sharp(Buffer.from(uploaded[2])).metadata();
    expect(m.exif).toBeUndefined();expect(m.width).toBe(256);expect(m.height).toBe(256);
    const pixels=await sharp(Buffer.from(uploaded[2])).raw().toBuffer();
    expect([...pixels.subarray(0,3)].every(v=>v>240)).toBe(true);
    expect([...pixels.subarray((128*256+128)*3,(128*256+128)*3+3)].some(v=>v<200)).toBe(true);
    expect(b.reserve).toHaveBeenCalledWith("synthetic-user",fixture,"11");
    expect(b.beginUpload).toHaveBeenCalledWith("synthetic-user",fixture,"new-rev");
    expect(b.publish).toHaveBeenCalledWith("synthetic-user",fixture,"new-rev");
    expect((await handleChildPhoto(request("PUT","test",await byte(64)),fixture,b)).status).toBe(422);
    expect((await handleChildPhoto(request("PUT","test",new Uint8Array(98305)),fixture,b)).status).toBe(422);
    expect((await handleChildPhoto(request("PUT","test",new Uint8Array([1,2,3,4])),fixture,b)).status).toBe(422);
    expect(b.upload).toHaveBeenCalledTimes(1);
  });
  it("revalidates current authorized generation without downloading bytes",async()=>{
    const b=fake(false);
    const same=new Request(url,{headers:{Authorization:"Bearer test","X-BebeStat-Known-Generation":"11"}});
    const r=await handleChildPhoto(same,fixture,b);
    expect(r.status).toBe(204);expect(r.headers.get("Cache-Control")).toContain("no-store");
    expect(r.headers.get("X-BebeStat-Photo-Generation")).toBe("11");
    expect(b.download).not.toHaveBeenCalled();
  });
  it("returns an authorized generation for an empty slot and withholds it on denial", async () => {
    const backend = fake();
    backend.view.mockResolvedValueOnce({ revision: null, can_edit: true, generation: "12" });
    const empty = await handleChildPhoto(request("GET"), fixture, backend);
    expect(empty.status).toBe(204);
    expect(empty.headers.get(CHILD_PHOTO_GENERATION)).toBe("12");
    expect(backend.download).not.toHaveBeenCalled();

    backend.view.mockResolvedValueOnce(null);
    const denied = await handleChildPhoto(request("GET"), fixture, backend);
    expect(denied.status).toBe(403);
    expect(denied.headers.has(CHILD_PHOTO_GENERATION)).toBe(false);
  });
  it("rejects a missing or stale editor generation before any write", async () => {
    const backend = fake();
    expect((await handleChildPhoto(request("DELETE", "test", undefined, null), fixture, backend)).status).toBe(428);
    expect((await handleChildPhoto(request("DELETE", "test", undefined, "10"), fixture, backend)).status).toBe(409);
    expect((await handleChildPhoto(request("PUT", "test", await byte(), "10"), fixture, backend)).status).toBe(409);
    expect(backend.clear).not.toHaveBeenCalled();
    expect(backend.reserve).not.toHaveBeenCalled();
    expect(backend.upload).not.toHaveBeenCalled();
  });
  it("rejects stale original intent, never uploading after a post-read clear",async()=>{
    const b=fake();
    b.reserve.mockRejectedValueOnce(new Error("PHOTO_CONFLICT"));
    expect((await handleChildPhoto(request("PUT","test",await byte()),fixture,b)).status).toBe(409);
    expect(b.reserve).toHaveBeenCalledWith("synthetic-user",fixture,"11");
    expect(b.upload).not.toHaveBeenCalled();
    b.clear.mockRejectedValueOnce(new Error("PHOTO_CONFLICT"));
    expect((await handleChildPhoto(request("DELETE"),fixture,b)).status).toBe(409);
    expect(b.clear).toHaveBeenCalledWith("synthetic-user",fixture,"11");
  });
  it("does not dispatch Storage upload when the start transition fails", async () => {
    const backend = fake();
    backend.beginUpload.mockRejectedValueOnce(new Error("PHOTO_CONFLICT"));
    const response = await handleChildPhoto(request("PUT", "test", await byte()), fixture, backend);
    expect(response.status).toBe(409);
    expect(backend.upload).not.toHaveBeenCalled();
    expect(backend.publish).not.toHaveBeenCalled();
  });
  it("does not report publication if the active owner is revoked before commit",async()=>{
    const b=fake();
    b.publish.mockRejectedValueOnce(new Error("PHOTO_FORBIDDEN"));
    const r=await handleChildPhoto(request("PUT","test",await byte()),fixture,b);
    expect(r.status).toBe(403);
    expect(b.upload).toHaveBeenCalledTimes(1);
    expect(b.clear).not.toHaveBeenCalled();
  });
});
