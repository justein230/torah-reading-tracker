import { useState } from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../helpers/renderWithProviders.js';
import type { LocationStat } from '../../../src/types/index.js';

const fetchLocationStats = vi.fn();
vi.mock('../../../src/api.js', () => ({ fetchLocationStats: () => fetchLocationStats() }));

import { LocationField } from '../../../src/components/shared/LocationField.js';

const stat = (location: string, count: number): LocationStat =>
  ({ location, count, past_count: count, upcoming_count: 0 });

function Harness({ onChange }: { onChange: (v: string) => void }) {
  const [value, setValue] = useState('');
  return <LocationField value={value} onChange={v => { setValue(v); onChange(v); }} />;
}

const input = () => screen.getByLabelText('Location (optional)', { selector: 'input' });

describe('LocationField', () => {
  beforeEach(() => {
    fetchLocationStats.mockResolvedValue([stat('Shul', 5), stat('Home', 3), stat('Camp Shalom', 1), stat('', 9)]);
  });

  it('suggests nothing before anything is typed', async () => {
    renderWithProviders(<Harness onChange={vi.fn()} />);
    await waitFor(() => expect(fetchLocationStats).toHaveBeenCalled());
    fireEvent.focus(input());
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('suggests known places once a letter is typed, prefix matches first', async () => {
    renderWithProviders(<Harness onChange={vi.fn()} />);
    await waitFor(() => expect(fetchLocationStats).toHaveBeenCalled());
    fireEvent.focus(input());
    fireEvent.change(input(), { target: { value: 's' } });

    const options = await screen.findAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['Shul', 'Camp Shalom']);
  });

  it('fills the field when a suggestion is picked', async () => {
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    await waitFor(() => expect(fetchLocationStats).toHaveBeenCalled());
    fireEvent.focus(input());
    fireEvent.change(input(), { target: { value: 'h' } });

    fireEvent.click(await screen.findByRole('option', { name: 'Home' }));
    expect(onChange).toHaveBeenLastCalledWith('Home');
    expect(input()).toHaveValue('Home');
  });

  it('still works as a plain text input when the fetch fails', async () => {
    fetchLocationStats.mockRejectedValue(new Error('offline'));
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);
    fireEvent.change(input(), { target: { value: 'Beach' } });
    expect(onChange).toHaveBeenLastCalledWith('Beach');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });
});
