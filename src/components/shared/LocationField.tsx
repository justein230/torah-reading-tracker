import { Autocomplete } from '@mantine/core';
import { useKnownLocations } from '../../hooks/useKnownLocations.js';
import { filterLocations } from '../../utils/locationSuggestions.js';

interface LocationFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  mb?: number;
}

/**
 * Free-text location input that suggests places already read at once a letter is typed.
 * Filtering is done up front by filterLocations, so Mantine's own filter is a pass-through.
 */
export function LocationField({ value, onChange, placeholder = 'e.g. Home, Shul', mb }: Readonly<LocationFieldProps>) {
  const known       = useKnownLocations();
  const suggestions = filterLocations(known, value);

  return (
    <Autocomplete
      label="Location (optional)"
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      data={suggestions}
      filter={({ options }) => options}
      mb={mb}
    />
  );
}
