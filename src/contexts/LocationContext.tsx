import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_CITY_NAME, cityByName, cityOrDefault, findCityDistrict } from '@/lib/cities';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

export interface UserLocation {
  label: string;
  /** City name from src/lib/cities.ts. Choices saved before cities existed are İzmir. */
  city: string;
  lat: number;
  lng: number;
  /**
   * True when lat/lng is the person's own area (a district with a known position, or the device
   * location rounded to about 1 km); false when only the city was chosen and lat/lng is its centre.
   * Distances and "nearest first" only mean something when it is true. Choices saved before this
   * field existed were always districts, so a missing value reads as true.
   */
  precise?: boolean;
}

/** The location for a city as a whole: its centre, labelled with the city's name. */
export function cityLocation(cityName: string): UserLocation {
  const city = cityOrDefault(cityName);
  return { label: city.name, city: city.name, lat: city.center.lat, lng: city.center.lng, precise: false };
}

function defaultLocation(): UserLocation {
  const city = cityOrDefault(DEFAULT_CITY_NAME);
  return { label: city.center.name, city: city.name, lat: city.center.lat, lng: city.center.lng, precise: false };
}

interface LocationValue {
  location: UserLocation;
  /** The person chose a city (or an area in one) on this device or on their account. */
  hasChosen: boolean;
  /** The location is the person's own area, so distances and "nearest first" can be shown. */
  hasArea: boolean;
  setLocation: (loc: UserLocation) => Promise<void>;
}

const STORAGE_KEY = 'veyra.location';
const LocationContext = createContext<LocationValue | null>(null);

function readStored(): UserLocation | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.lat === 'number' && typeof parsed?.lng === 'number' && typeof parsed?.label === 'string') {
      return { label: parsed.label, lat: parsed.lat, lng: parsed.lng, city: cityByName(parsed.city)?.name ?? DEFAULT_CITY_NAME, precise: parsed.precise !== false };
    }
  } catch {
    /* ignore malformed storage */
  }
  return null;
}

export function LocationProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const stored = readStored();
  const [location, setLoc] = useState<UserLocation>(stored ?? defaultLocation());
  const [hasChosen, setHasChosen] = useState(!!stored);

  useEffect(() => {
    if (!stored && profile?.latitude != null && profile.longitude != null) {
      const city = cityOrDefault(profile.city).name;
      const label = profile.district ?? city;
      // A city chosen as a whole is saved with the city's name as its district.
      const precise = label !== city && !findCityDistrict(city, label)?.approx;
      setLoc({ label, city, lat: profile.latitude, lng: profile.longitude, precise });
      setHasChosen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const setLocation = useCallback(
    async (loc: UserLocation) => {
      setLoc(loc);
      setHasChosen(true);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(loc));
      } catch {
        /* storage blocked or full: the choice still applies for this visit */
      }
      if (profile) {
        const { error } = await supabase
          .from('profiles')
          .update({
            city: loc.city,
            district: loc.label,
            // Saved at roughly 1 km resolution so an exact home address is never stored.
            latitude: Math.round(loc.lat * 100) / 100,
            longitude: Math.round(loc.lng * 100) / 100,
          })
          .eq('id', profile.id);
        if (error) console.error('location save failed', error);
      }
    },
    [profile],
  );

  const hasArea = hasChosen && location.precise !== false;
  return <LocationContext.Provider value={{ location, hasChosen, hasArea, setLocation }}>{children}</LocationContext.Provider>;
}

export function useUserLocation(): LocationValue {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useUserLocation must be used inside LocationProvider');
  return ctx;
}
