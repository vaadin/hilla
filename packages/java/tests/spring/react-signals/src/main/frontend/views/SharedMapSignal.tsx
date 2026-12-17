import { Button } from '@vaadin/react-components';
import { useSignal, type ValueSignal } from '@vaadin/hilla-react-signals';
import { MapSignalService } from 'Frontend/generated/endpoints.js';

const entries = MapSignalService.entries()!;

// Each entry of the map is a signal of its own, so its value is rendered by a
// component that only depends on that entry.
function EntryRow({ entryKey, entry }: { readonly entryKey: string; readonly entry: ValueSignal<string> }) {
  return (
    <div data-testid="entry">
      <span>{entryKey}</span>=<span>{entry.value}</span>
    </div>
  );
}

export default function SharedMapSignalView() {
  const key = useSignal('');
  const value = useSignal('');

  return (
    <div>
      <h3 id="entryCount">Count: {entries.value.size}</h3>

      <div id="entryList">
        {[...entries.value]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([entryKey, entry]) => (
            <EntryRow key={entry.id} entryKey={entryKey} entry={entry} />
          ))}
      </div>

      <br />
      <input
        id="keyInput"
        value={key.value}
        onChange={(e) => {
          key.value = e.target.value;
        }}
        placeholder="Key"
      />
      <input
        id="valueInput"
        value={value.value}
        onChange={(e) => {
          value.value = e.target.value;
        }}
        placeholder="Value"
      />
      <Button id="putBtn" onClick={() => entries.put(key.value, value.value)}>
        Put
      </Button>
      <Button
        id="putIfAbsentBtn"
        onClick={() => {
          MapSignalService.putIfAbsent(key.value, value.value).catch(console.error);
        }}
      >
        Put if absent on the server
      </Button>
      <Button id="removeBtn" onClick={() => entries.remove(key.value)}>
        Remove
      </Button>
      <Button id="clearBtn" onClick={() => entries.clear()}>
        Clear All
      </Button>
    </div>
  );
}
