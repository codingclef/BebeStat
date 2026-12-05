const requestTimeoutMs = 8_000;
export const weatherLifetimeMs = 30 * 60_000;
export const weatherAttribution = "https://open-meteo.com/";
export const placeAttribution = "https://www.openstreetmap.org/copyright";

export type Coordinates = { latitude: number; longitude: number };
export type WeatherPlace = Coordinates & { id: number; label: string };
export type Weather = { temperature: number; kind: WeatherKind; validAt: number };

type WeatherKind = "clear" | "cloud" | "fog" | "rain" | "snow" | "thunder";
const codes: Record<WeatherKind, readonly number[]> = {
  clear: [0],
  cloud: [1, 2, 3],
  fog: [45, 48],
  rain: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82],
  snow: [71, 73, 75, 77, 85, 86],
  thunder: [95, 96, 99],
};

function validCoordinates(point: Coordinates) {
  return Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90
    && Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180;
}

async function readJson(url: URL, timeoutMs = requestTimeoutMs) {
  const response = await fetch(url, {
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("Weather request failed");
  return response.json();
}

export async function findWeatherPlaces(query: string, language: "ko" | "ja"): Promise<WeatherPlace[]> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: query.trim(), count: "6", language }).toString();
  const result = await readJson(url);
  if (!Array.isArray(result?.results)) return [];
  return result.results.flatMap((place: WeatherPlace & { name?: string; admin1?: string; country?: string }) => {
    if (!place || !Number.isInteger(place.id) || typeof place.name !== "string" || !validCoordinates(place)) return [];
    const names = [place.name, place.admin1, place.country].filter((name): name is string => typeof name === "string" && !!name);
    return [{ id: place.id, label: [...new Set(names)].join(" · "), latitude: place.latitude, longitude: place.longitude }];
  }).slice(0, 6);
}

export async function findCurrentWeatherPlace(point: Coordinates): Promise<string | undefined> {
  if (!validCoordinates(point)) return undefined;
  const url = new URL("https://photon.komoot.io/reverse");
  url.search = new URLSearchParams({
    lat: point.latitude.toFixed(2),
    lon: point.longitude.toFixed(2),
    lang: "default",
    limit: "1",
    radius: "4",
  }).toString();
  for (const layer of ["city", "district", "county", "state"]) url.searchParams.append("layer", layer);

  try {
    const result = await readJson(url, 2_500);
    const place = Array.isArray(result?.features) ? result.features[0]?.properties : undefined;
    if (!place || typeof place.name !== "string") return undefined;
    const name = place.name.trim();
    if (!name || name.length > 80) return undefined;
    if (place.type === "district") {
      const city = typeof place.city === "string" ? place.city.trim() : "";
      return city && city.length <= 80 && city !== name ? `${city} ${name}` : name;
    }
    if (place.type === "city" || place.type === "county" || place.type === "state") return name;
    return undefined;
  } catch {
    return undefined;
  }
}

export async function fetchOutfitWeather(coordinates: Coordinates): Promise<Weather> {
  if (!validCoordinates(coordinates)) throw new Error("Invalid forecast coordinates");
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: coordinates.latitude.toFixed(2),
    longitude: coordinates.longitude.toFixed(2),
    current: "temperature_2m,weather_code",
    timeformat: "unixtime",
  }).toString();
  const result = await readJson(url);
  const { temperature_2m: temperature, time, weather_code: code } = result?.current ?? {};
  const kind = (Object.keys(codes) as WeatherKind[]).find((name) => codes[name].includes(code));
  if (!Number.isFinite(temperature) || temperature < -90 || temperature > 65 || !Number.isSafeInteger(time) || time <= 0 || !kind) throw new Error("Invalid forecast");
  const forecast = { temperature: Math.round(temperature), kind, validAt: time * 1_000 };
  if (!isCurrentWeather(forecast, Date.now())) throw new Error("Outdated forecast");
  return forecast;
}

export function isCurrentWeather(weather: Weather, now: number) {
  return weather.validAt <= now + 10 * 60_000 && now < weather.validAt + weatherLifetimeMs;
}

export function getWeatherLocation(): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    const deadline = window.setTimeout(() => reject(new Error("Location timed out")), requestTimeoutMs);
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          window.clearTimeout(deadline);
          resolve({ latitude: coords.latitude, longitude: coords.longitude });
        },
        (error) => {
          window.clearTimeout(deadline);
          reject(error);
        },
        { enableHighAccuracy: false, timeout: requestTimeoutMs, maximumAge: 0 },
      );
    } catch (error) {
      window.clearTimeout(deadline);
      reject(error);
    }
  });
}
