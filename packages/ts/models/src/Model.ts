import type { EmptyObject } from 'type-fest';

export interface JvmTypeRef {
  jvmType: string;
  genericArguments?: JvmTypeRef[];
}

export type AnnotationValue = AnnotationValue[] | JvmTypeRef | boolean | number | string | undefined;

export interface Annotation {
  jvmType: string;
  attributes?: Record<string, AnnotationValue>;
}

/**
 * The metadata of a model.
 */
export interface ModelMetadata {
  jvmType?: string;
  annotations?: Annotation[];
}

/**
 * The target to which a model is attached. It could be a Binder instance, a
 * Signal or another object. However, it could never be another model.
 */
export type Target<T = unknown> = {
  readonly model?: Model<T>;
  readonly value: T;
};

export const nothing = Symbol('nothing');

const detachedTarget: Target = Object.create(
  {
    toString: () => ':detached:',
  },
  {
    model: { value: undefined },
    value: { value: nothing },
  },
);

export declare enum Enum {}

export type AnyObject = Readonly<Record<never, never>>; // {}

/**
 * The value types a model can be pinned to a single instance of.
 */
export type Literal = boolean | number | string;

/* eslint-disable tsdoc/syntax */
/**
 * The symbol that represents the {@link Model[$key]} property.
 */
export const $key = Symbol('key');

/**
 * The symbol that represents the {@link Model[$name]} property.
 */
export const $name = Symbol('name');

/**
 * The symbol that represents the {@link Model[$owner]} property.
 */
export const $owner = Symbol('owner');

/**
 * The symbol that represents the {@link Model[$meta]} property.
 */
export const $meta = Symbol('meta');

/**
 * The symbol that represents the {@link Model[$optional]} property.
 */
export const $optional: unique symbol = Symbol('optional');

/**
 * The symbol that represents the {@link Model[$defaultValue]} property.
 */
export const $defaultValue = Symbol('defaultValue');

/**
 * The symbol that represents the constraints property of the {@link Model} type.
 */
export const $constraints = Symbol('constraints');

/**
 * The symbol that represents the {@link UnionModel[$members]} property.
 */
export const $members = Symbol('members');

/**
 * The symbol that holds the provider of a base model that was not available
 * when the model was built. A lazily extended model keeps its base out of the
 * prototype chain, so this is the only record of the inheritance.
 */
export const $lazyParent = Symbol('lazyParent');

/* eslint-enable tsdoc/syntax */

/**
 * Extracts the value type the model represents.
 */
export type Value<M extends Model> = M extends Model<infer T> ? T : never;

/**
 * Extracts the list of extra properties of the model.
 *
 * The members every model has are removed from what is inferred. TypeScript
 * 7.1 infers the whole model as `EX` when the model is written as an alias
 * that takes no type arguments, such as `StringModel`, and an optional of it
 * then lost `undefined` from its value.
 */
export type Extensions<M extends Model> = M extends Model<unknown, infer EX> ? Omit<EX, keyof Model> : AnyObject;

/**
 * The symbol that represents the {@link Constraint} method asserting supported model.
 */
export const $assertSupportedModel = Symbol('assertSupportedModel');

/**
 * The symbol that represents the names of the attributes a
 * {@link NonAttributedConstraint} declares, including those without a default
 * value.
 */
export const $attributeNames = Symbol('attributeNames');

/**
 * The constraint function type.
 */
export type ConstraintFn<
  V = unknown,
  N extends string = string,
  A extends AnyObject = AnyObject,
> = EmptyObject extends A
  ? (attributes?: A) => Constraint<V, N, A>
  : { readonly value: never } extends A
    ? (valueOrAttributes: (A & { readonly value: unknown })['value'] | A) => Constraint<V, N, A>
    : (attributes: A) => Constraint<V, N, A>;

/**
 * The constraint type that doesn't necessarily have attributes specified.
 *
 * @typeParam V - The type of the data described by the model.
 * @typeParam N - The name of the constraint.
 * @typeParam A - The attributes of the constraint.
 */
export type NonAttributedConstraint<
  V = unknown,
  N extends string = string,
  A extends AnyObject = AnyObject,
> = ConstraintFn<V, N, A> &
  Readonly<{
    attributes: A;
    name: N;
    [$assertSupportedModel](model: Model<V>): void;
    [$attributeNames]: ReadonlyArray<string & keyof A>;
  }>;

/**
 * The constraint type with specified attributes.
 *
 * @typeParam V - The type of the data described by the model.
 * @typeParam N - The name of the constraint.
 * @typeParam A - The attributes of the constraint.
 */
export type Constraint<V = unknown, N extends string = string, A extends AnyObject = AnyObject> = Readonly<{
  attributes: A;
  name: N;
  [$assertSupportedModel](model: Model<V>): void;
}>;

/**
 * A model that represents a specific type of data.
 *
 * @typeParam V - The type of the data described by the model.
 * @typeParam EX - The extra properties of the model. It could be either a model
 * that represents a property of the object the current model describe, or a
 * model-specific metadata. It's recommended to use a symbol as a key for the
 * metadata property to avoid the potential naming conflicts with the described
 * object properties.
 *
 * @remarks
 * Since we know the full model definition only on this step, the `R` type
 * parameter is essential to describe a model with self-reference properties.
 */
export type Model<V = unknown, EX extends AnyObject = AnyObject> = EX & {
  /**
   * The key of the model in the owner model.
   */
  readonly [$key]: keyof any;

  /**
   * The name of the model. For attached models, the name will be prefixed
   * with the `@` symbol.
   */
  readonly [$name]: string;

  /**
   * The owner model of the model. For detached models, the owner will always
   * be a specific global object `detachedTarget`.
   */
  readonly [$owner]: Model | Target;

  /**
   * The metadata of the model.
   */
  readonly [$meta]?: ModelMetadata;

  /**
   * Whether the model is optional. It describes if the data described by
   * this model is nullable.
   */
  readonly [$optional]: boolean;

  /**
   * The list of validation constraints for the model.
   */
  readonly [$constraints]: readonly Constraint[];

  /**
   * The default value of the model.
   */
  readonly [$defaultValue]: V;
  readonly [Symbol.toStringTag]: string;
  [Symbol.hasInstance](value: any): value is Model<V, EX>;

  /**
   * Creates the default value of the model.
   *
   * @deprecated Use the `$defaultValue` property instead.
   */
  createEmptyValue(this: void): V;
  toString(): string;
};

/**
 * A function that provides a default value for a model.
 *
 * @typeParam V - The type of the data described by the model.
 * @typeParam EX - The extra properties of the model.
 * @typeParam R - The keys of the self-referencing properties of the model.
 */
export type DefaultValueProvider<V, EX extends AnyObject = AnyObject> = (model: Model<V, EX>) => V;

/**
 * Whether the model is reachable from the value through `$lazyParent` links.
 *
 * A lazily extended model keeps its base out of the prototype chain, because
 * the stand-in already serves the base's properties and leaving the base in
 * would offer them twice. The chain alone therefore cannot answer `instanceof`
 * for such a base, and the recorded link has to be followed instead.
 */
function inheritsLazily(target: object, value: object): boolean {
  for (let model: object | null = value; model; model = Object.getPrototypeOf(model)) {
    // an own property: a link read off the prototype belongs to the base itself
    const provider = Object.getOwnPropertyDescriptor(model, $lazyParent)?.value as (() => Model) | undefined;

    if (provider) {
      const base = provider();

      if (target === base || Object.prototype.isPrototypeOf.call(target, base) || inheritsLazily(target, base)) {
        return true;
      }
    }
  }

  return false;
}

export const Model: Model = Object.create(null, {
  [$key]: {
    value: 'model',
  },
  [$name]: {
    value: 'unknown',
  },
  [$owner]: {
    value: detachedTarget,
  },
  [$meta]: {},
  [$optional]: {
    value: false,
  },
  [$defaultValue]: {},
  [$constraints]: {
    value: [],
  },
  [Symbol.toStringTag]: {
    get(this: Model) {
      return this[$name];
    },
  },
  [Symbol.hasInstance]: {
    value(this: Model, o: unknown) {
      return (
        typeof o === 'object' &&
        o != null &&
        (this === o || Object.prototype.isPrototypeOf.call(this, o) || inheritsLazily(this, o))
      );
    },
  },
  createEmptyValue: {
    // bound to the model, so that it also works when detached, e.g. passed
    // as `useState(PersonModel.createEmptyValue)`
    get(this: Model) {
      return () => this[$defaultValue];
    },
  },
  toString: {
    value(this: Model) {
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      return `[${String(this[$owner])} / ${String(this[$key])}${this[$optional] ? '?' : ''}] ${this[$name]}`;
    },
  },
});

// The following symbols are used to define HKT signatures for model converter
// functions, enabling type inference for functional composition for them.
// Inspired by: https://stackoverflow.com/a/69247453

/**
 * The symbol marking source (parameter) type for model converter HKT
 * signatures.
 */
export declare const $sourceModel: unique symbol;

/**
 * The symbol marking target (return) type for model converter HKT
 * signatures.
 */
export declare const $targetModel: unique symbol;

/**
 * Base HKT signature for model converter functions. Corresponds to a function
 * such as.
 */
export type ModelConverter<SM extends Model = Model, TM extends Model = Model> = {
  readonly [$sourceModel]: SM;
  readonly [$targetModel]: TM;
};

/**
 * Gets the source type of the given model converter HKT signature.
 */
export type SourceModel<MC extends ModelConverter> = MC[typeof $sourceModel];

/**
 * Gets the target type of the given model converter HKT signature for the given
 * source type.
 */
export type TargetModel<MC extends ModelConverter, SM extends SourceModel<MC>> = (MC & {
  readonly [$sourceModel]: SM;
})[typeof $targetModel];

/**
 * Makes functional composition of two given model converter HKT signatures,
 * given A(x) and B(x) returns A(B(x)) HKT signature.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-arguments
export interface CompositeOf<A extends ModelConverter, B extends ModelConverter<Model, SourceModel<A>>>
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-arguments
  extends ModelConverter<SourceModel<B>> {
  readonly [$targetModel]: TargetModel<A, TargetModel<B, SourceModel<this>>>;
}
