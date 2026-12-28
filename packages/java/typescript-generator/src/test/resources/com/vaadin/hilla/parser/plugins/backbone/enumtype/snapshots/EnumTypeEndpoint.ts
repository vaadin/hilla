import type { EndpointRequestInit } from '@vaadin/hilla-frontend';
import type AmbiguousEnum from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/AmbiguousEnum.js';
import type EnumEntity from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/EnumEntity.js';
import type LabelledEnum from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/LabelledEnum.js';
import type NumberedEnum from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/NumberedEnum.js';
import type RenamedEnum from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/RenamedEnum.js';
import type RuntimeConfiguredEnum from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/RuntimeConfiguredEnum.js';
import type RuntimeLabelledEnum from './com/vaadin/hilla/parser/plugins/backbone/enumtype/EnumTypeEndpoint/RuntimeLabelledEnum.js';
import client from './connect-client.default.js';

async function echoAmbiguous(value: AmbiguousEnum | undefined, init?: EndpointRequestInit): Promise<AmbiguousEnum | undefined> {
  return client.call('EnumTypeEndpoint', 'echoAmbiguous', { value }, init);
}

async function echoEnum(value: EnumEntity | undefined, init?: EndpointRequestInit): Promise<EnumEntity | undefined> {
  return client.call('EnumTypeEndpoint', 'echoEnum', { value }, init);
}

async function echoLabelled(value: LabelledEnum | undefined, init?: EndpointRequestInit): Promise<LabelledEnum | undefined> {
  return client.call('EnumTypeEndpoint', 'echoLabelled', { value }, init);
}

async function echoListEnum(enumList: Array<EnumEntity | undefined> | undefined, init?: EndpointRequestInit): Promise<Array<EnumEntity | undefined> | undefined> {
  return client.call('EnumTypeEndpoint', 'echoListEnum', { enumList }, init);
}

async function echoNumbered(value: NumberedEnum | undefined, init?: EndpointRequestInit): Promise<NumberedEnum | undefined> {
  return client.call('EnumTypeEndpoint', 'echoNumbered', { value }, init);
}

async function echoRenamed(value: RenamedEnum | undefined, init?: EndpointRequestInit): Promise<RenamedEnum | undefined> {
  return client.call('EnumTypeEndpoint', 'echoRenamed', { value }, init);
}

async function echoRuntimeConfigured(value: RuntimeConfiguredEnum | undefined, init?: EndpointRequestInit): Promise<RuntimeConfiguredEnum | undefined> {
  return client.call('EnumTypeEndpoint', 'echoRuntimeConfigured', { value }, init);
}

async function echoRuntimeLabelled(value: RuntimeLabelledEnum | undefined, init?: EndpointRequestInit): Promise<RuntimeLabelledEnum | undefined> {
  return client.call('EnumTypeEndpoint', 'echoRuntimeLabelled', { value }, init);
}

async function getEnum(init?: EndpointRequestInit): Promise<EnumEntity | undefined> {
  return client.call('EnumTypeEndpoint', 'getEnum', {}, init);
}

async function setEnum(value: EnumEntity | undefined, init?: EndpointRequestInit): Promise<void> {
  return client.call('EnumTypeEndpoint', 'setEnum', { value }, init);
}

export { echoAmbiguous, echoEnum, echoLabelled, echoListEnum, echoNumbered, echoRenamed, echoRuntimeConfigured, echoRuntimeLabelled, getEnum, setEnum };
