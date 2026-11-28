import { MultiSelect, TextInput, Button, Group, Text } from '@mantine/core';
import { DateField } from './shared/DateField.js';
import type { SessionEditState } from '../hooks/useReadingCrud.js';

const MIXED = 'Differs between aliyot — leave blank to keep each';

/** Edits a whole session: one date, note and location for every aliyah, plus a picker per parsha/occasion. */
export function SessionEditForm({ session }: Readonly<{ session: SessionEditState }>) {
  const { edit, details, sections, records, msg } = session;
  if (!edit || !details || !records) return null;

  return (
    <div>
      <DateField
        label="Date"
        value={edit.date ? new Date(edit.date + 'T00:00:00') : null}
        onChange={d => session.setDate(d ? new Date(d + 'T00:00:00') : null)}
        firstDayOfWeek={0}
        valueFormat="YYYY-MM-DD"
        mb={12}
      />

      {sections.map(sec => (
        <MultiSelect
          key={sec.key}
          label={sec.title}
          data={sec.options}
          value={edit.picked[sec.key] ?? []}
          onChange={v => session.setPicked(sec.key, v)}
          mb={12}
        />
      ))}

      {records.hosafot.length > 0 && (
        <Text size="xs" c="dimmed" mb={12}>
          {records.hosafot.length} {records.hosafot.length === 1 ? 'hosafah moves' : 'hosafot move'} with the session; edit verse ranges on each row.
        </Text>
      )}

      <TextInput
        label="Occasion / note (optional)"
        placeholder={details.occasion.mixed ? MIXED : 'e.g. Shabbat Chanukah'}
        value={edit.occasion}
        onChange={e => session.setOccasion(e.target.value)}
        mb={12}
      />
      <TextInput
        label="Location (optional)"
        placeholder={details.location.mixed ? MIXED : 'e.g. Home, Shul'}
        value={edit.location}
        onChange={e => session.setLocation(e.target.value)}
        mb={16}
      />

      {msg && <Text size="sm" c="red" mb={12}>{msg}</Text>}

      <Group justify="flex-end" gap={8}>
        <Button variant="default" onClick={session.close}>Cancel</Button>
        <Button onClick={() => void session.submit()}>Save Changes</Button>
      </Group>
    </div>
  );
}
