import { afterEach, expect, it, vi } from "vitest";
import { fetchOutfitWeather, findCurrentWeatherPlace, findWeatherPlaces, isCurrentWeather, weatherLifetimeMs } from "./outfit-weather";

afterEach(() => vi.unstubAllGlobals());

it("requests only rounded location and current fields without credentials, and rejects stale data", async () => {
  const time = Math.floor(Date.now() / 1_000);
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ current: { temperature_2m: 15.8, time, weather_code: 61 } }))
    .mockResolvedValueOnce(Response.json({ current: { temperature_2m: 15.8, time: time - 3_600, weather_code: 61 } }));
  vi.stubGlobal("fetch", request);
  const weather = await fetchOutfitWeather({ latitude: 35.6481572, longitude: 139.6953709 });
  expect(weather).toMatchObject({ temperature: 16, kind: "rain" });
  expect(isCurrentWeather(weather, weather.validAt + weatherLifetimeMs)).toBe(false);
  const [url, options] = request.mock.calls[0];
  expect(Object.fromEntries(url.searchParams)).toEqual({
    latitude: "35.65", longitude: "139.70", current: "temperature_2m,weather_code", timeformat: "unixtime",
  });
  expect(options).toMatchObject({ credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
  expect(options.signal).toBeInstanceOf(AbortSignal);
  await expect(fetchOutfitWeather({ latitude: 35.65, longitude: 139.7 })).rejects.toThrow("Outdated forecast");
});

it("returns distinguishable matching municipalities and drops invalid results", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ results: [
    { id: 1, name: "Springfield", admin1: "Ohio", latitude: 39.9, longitude: -83.8 },
    { id: 2, name: "Springfield", admin1: "Illinois", latitude: 39.8, longitude: -89.6 },
    { id: 3, name: "Invalid", latitude: 190, longitude: -89.6 },
  ] })));
  expect((await findWeatherPlaces("Springfield", "ja")).map((place) => place.label)).toEqual(["Springfield · Ohio", "Springfield · Illinois"]);
});

it("looks up only a coarse administrative place and handles unavailable or non-area responses", async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ features: [{ properties: {
      type: "district", city: "東京都", name: "渋谷区", street: "Street", postcode: "123", housenumber: "45",
    } }] }))
    .mockResolvedValueOnce(Response.json({ features: [{ properties: { type: "district", name: "渋谷区" } }] }))
    .mockResolvedValueOnce(Response.json({ features: [{ properties: { type: "city", name: "서울특별시" } }] }))
    .mockResolvedValueOnce(Response.json({ features: [{ properties: { type: "house", name: "Private address", city: "Tokyo" } }] }))
    .mockRejectedValueOnce(new Error("Offline"));
  vi.stubGlobal("fetch", request);
  const point = { latitude: 35.65547, longitude: 139.69721 };
  await expect(findCurrentWeatherPlace(point)).resolves.toBe("東京都 渋谷区");
  const [url, options] = request.mock.calls[0];
  expect(url.origin + url.pathname).toBe("https://photon.komoot.io/reverse");
  expect(url.searchParams.get("lat")).toBe("35.66");
  expect(url.searchParams.get("lon")).toBe("139.70");
  expect(url.searchParams.get("lang")).toBe("default");
  expect(url.searchParams.getAll("layer")).toEqual(["city", "district", "county", "state"]);
  expect(options).toMatchObject({ credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
  await expect(findCurrentWeatherPlace(point)).resolves.toBe("渋谷区");
  await expect(findCurrentWeatherPlace(point)).resolves.toBe("서울특별시");
  await expect(findCurrentWeatherPlace(point)).resolves.toBeUndefined();
  await expect(findCurrentWeatherPlace(point)).resolves.toBeUndefined();
});
