import { Button } from '@vaadin/react-components';
import { useSignal } from '@vaadin/hilla-react-signals';
import type Profile from 'Frontend/generated/com/vaadin/hilla/test/signals/service/ValueSignalService/Profile.js';
import { ValueSignalService } from 'Frontend/generated/endpoints.js';

const profile = ValueSignalService.profile();

function format({ name, tags, nickname }: Profile): string {
  return `${name} [${tags.join(', ')}] ${nickname ?? '(no nickname)'}`;
}

export default function SharedValueSignalView() {
  const name = useSignal('');
  const tags = useSignal('');
  const nickname = useSignal('');
  const fromServer = useSignal('');

  return (
    <div>
      <span id="profile">{format(profile.value)}</span>
      <br />
      <input
        id="nameInput"
        value={name.value}
        onChange={(e) => {
          name.value = e.target.value;
        }}
        placeholder="Name"
      />
      <input
        id="tagsInput"
        value={tags.value}
        onChange={(e) => {
          tags.value = e.target.value;
        }}
        placeholder="Comma separated tags"
      />
      <input
        id="nicknameInput"
        value={nickname.value}
        onChange={(e) => {
          nickname.value = e.target.value;
        }}
        placeholder="Nickname, empty for none"
      />
      <Button
        id="setBtn"
        onClick={() => {
          profile.value = {
            name: name.value,
            tags: tags.value.split(',').filter((tag) => tag !== ''),
            nickname: nickname.value === '' ? undefined : nickname.value,
          };
        }}
      >
        Set
      </Button>
      <Button
        id="resetBtn"
        onClick={() => {
          ValueSignalService.reset().catch(console.error);
        }}
      >
        Reset on the server
      </Button>
      <br />
      <span id="fromServer">{fromServer}</span>
      <Button
        id="fetchBtn"
        onClick={async () => {
          fromServer.value = format(await ValueSignalService.fetchProfile());
        }}
      >
        Fetch from server
      </Button>
    </div>
  );
}
