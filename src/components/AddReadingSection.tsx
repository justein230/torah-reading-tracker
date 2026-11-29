import { Text } from '@mantine/core';
import { CollapsibleRow } from './shared/CollapsibleRow.js';
import { AddReadingForm } from './AddReadingForm.js';
import { useAddReading } from '../hooks/useReadingCrud.js';

interface AddReadingSectionProps {
  /** Reloads the Reading Log's records after a save, so the new reading gets its edit/delete controls. */
  loadReadings: () => Promise<void>;
}

/**
 * The Reading Log's collapsible "Add a Reading" card. It owns the add form's state, so changes in the
 * form re-render only this card rather than the whole log, and it preloads the form while the page is
 * idle so opening it on a phone only runs the slide animation.
 */
export function AddReadingSection({ loadReadings }: Readonly<AddReadingSectionProps>) {
  const { add, options } = useAddReading(loadReadings);
  return (
    <div className="add-reading-section">
      <CollapsibleRow summary={<Text fw={600}>Add a Reading</Text>} preload>
        <div className="add-reading-body">
          <AddReadingForm
            form={add.form} setField={add.setField} editId={null} recreate={false} locked={false} msg={add.msg}
            formTitle="Add Reading" submitLabel="Add Reading"
            doRecreate={() => {}} submit={() => void add.submit()} resetForm={add.reset}
            parshaOptions={options.parshaOptions} aliyahOptions={options.aliyahOptions}
            selectAllValues={options.selectAllValues}
            inModal
          />
        </div>
      </CollapsibleRow>
    </div>
  );
}
