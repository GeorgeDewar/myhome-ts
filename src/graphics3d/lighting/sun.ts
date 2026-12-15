import type { JsonGeoreference } from "../../model/json/Document";

const RADIANS = Math.PI / 180;
// The obliquity of the Earth's axis
const OBLIQUITY = 23.4397 * RADIANS;

/**
 * Where the sun is in the sky at a moment, seen from a place: its altitude above the horizon and its azimuth, clockwise
 * from true north, both in radians. Accurate to about a degree, which is plenty for lighting (after SunCalc).
 */
export const sunPosition = (date: Date, latitude: number, longitude: number) => {
  // Days since noon on 1 January 2000 (J2000)
  const days = date.getTime() / 86400000 - 10957.5;
  const anomaly = (357.5291 + 0.98560028 * days) * RADIANS;
  const centre = (1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly)) * RADIANS;
  const eclipticLongitude = anomaly + centre + (102.9372 + 180) * RADIANS;
  const declination = Math.asin(Math.sin(eclipticLongitude) * Math.sin(OBLIQUITY));
  const rightAscension = Math.atan2(Math.sin(eclipticLongitude) * Math.cos(OBLIQUITY), Math.cos(eclipticLongitude));
  const siderealTime = (280.16 + 360.9856235 * days + longitude) * RADIANS;
  const hourAngle = siderealTime - rightAscension;
  const phi = latitude * RADIANS;
  const altitude = Math.asin(
    Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle),
  );
  // Measured from south towards west, then turned to be from north towards east
  const fromSouth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi),
  );
  const azimuth = (((fromSouth + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { altitude, azimuth };
};

/**
 * The direction towards the sun in the 3D view's axes: x and z along the plan's x and y, and y up. The plan's upward
 * axis, which is -y, points at the georeference's bearing clockwise from true north.
 */
export const sunDirection = (date: Date, reference: JsonGeoreference): [number, number, number] => {
  const { altitude, azimuth } = sunPosition(date, reference.latitude, reference.longitude);
  const east = Math.cos(altitude) * Math.sin(azimuth);
  const north = Math.cos(altitude) * Math.cos(azimuth);
  const bearing = reference.bearing * RADIANS;
  return [
    east * Math.cos(bearing) - north * Math.sin(bearing),
    Math.sin(altitude),
    -east * Math.sin(bearing) - north * Math.cos(bearing),
  ];
};
