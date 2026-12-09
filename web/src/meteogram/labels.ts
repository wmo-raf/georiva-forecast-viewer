/** UI strings and unit suffixes. The viewer is English only; units are Forti's: °C, mm and m/s. */
export interface Labels {
  temperature: string;
  precipitation: string;
  wind: string;
  gust: string;
  /** Unit suffixes, including any leading space. */
  unitTemperature: string;
  unitPrecipitation: string;
  unitWind: string;
  /** Accessible name for the SVG root. */
  meteogramAria: string;
  noForecast: string;
}

export const LABELS: Labels = {
  temperature: "Temperature",
  precipitation: "Precipitation",
  wind: "Wind",
  gust: "Gust",
  unitTemperature: "°C",
  unitPrecipitation: " mm",
  unitWind: " m/s",
  meteogramAria: "Forecast meteogram",
  noForecast: "No forecast data to show.",
};
