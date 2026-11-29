import { useEffect, useState } from 'react';
import { fetchLocationStats } from '../api.js';
import { knownLocations } from '../utils/locationSuggestions.js';

/**
 * The places readings have been logged at before, most-used first, for location
 * suggestions. Fetched once per mount, so a form opened after a save sees the new place.
 * Starts (and stays, if the fetch fails) empty, which leaves the field as plain text.
 */
export function useKnownLocations(): string[] {
  const [locations, setLocations] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchLocationStats()
      .then(stats => { if (!cancelled) setLocations(knownLocations(stats)); })
      .catch(() => { /* suggestions are optional; keep the empty list */ });
    return () => { cancelled = true; };
  }, []);

  return locations;
}
