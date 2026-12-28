import m from '@vaadin/hilla-models';
import AmbiguousEnum from './AmbiguousEnum.js';

const AmbiguousEnumModel = m.enum(AmbiguousEnum, 'AmbiguousEnum');
type AmbiguousEnumModel = typeof AmbiguousEnumModel;

export default AmbiguousEnumModel;
