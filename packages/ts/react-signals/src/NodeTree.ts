import {
  EDGE,
  isAdoptAsCommand,
  isAdoptAtCommand,
  isClearCommand,
  isClearOwnerCommand,
  isIncrementCommand,
  isInsertCommand,
  isKeyCondition,
  isLastUpdateCondition,
  isPositionCondition,
  isPutCommand,
  isPutIfAbsentCommand,
  isRemoveByKeyCommand,
  isRemoveCommand,
  isSetCommand,
  isSnapshotCommand,
  isTransactionCommand,
  isValueCondition,
  ZERO,
  type AdoptAsCommand,
  type AdoptAtCommand,
  type ClearOwnerCommand,
  type Id,
  type IncrementCommand,
  type InsertCommand,
  type KeyCondition,
  type ListPosition,
  type Node,
  type PositionCondition,
  type PutCommand,
  type PutIfAbsentCommand,
  type RemoveByKeyCommand,
  type RemoveCommand,
  type SignalCommand,
} from './commands.js';

/**
 * The id of a node in a signal tree. The root node always uses the zero id.
 */
export type NodeId = Id;

/**
 * The id of the root node of a signal tree.
 */
export const ROOT: NodeId = '';

/**
 * The data of a single node in a signal tree.
 * <p>
 * A node without a `value` property has no value at all, which is different
 * from a node whose value is `null`.
 */
export type NodeData = Readonly<{
  value?: unknown;
  listChildren: readonly NodeId[];
  mapChildren: Readonly<Record<string, NodeId>>;
  parent: NodeId | null;
  /**
   * The id of the command that last changed the node, used by `last`
   * conditions and to recognise commands that a snapshot already contains.
   */
  lastUpdate: Id | null;
  /**
   * The id of the owner that the node is removed with, if any.
   */
  scopeOwner: Id | null;
}>;

/**
 * An immutable snapshot of a signal tree.
 * <p>
 * Applying a command never mutates a tree but returns a new one, which makes it
 * possible to keep a confirmed tree around while a queue of unconfirmed
 * commands is repeatedly replayed on top of it.
 */
export type NodeTree = ReadonlyMap<NodeId, NodeData>;

const EMPTY_NODE: NodeData = {
  listChildren: [],
  mapChildren: {},
  parent: null,
  lastUpdate: null,
  scopeOwner: null,
};

/**
 * Creates a tree that only contains a root node with the given value.
 */
export function emptyTree(rootValue?: unknown): NodeTree {
  return new Map([[ROOT, { ...EMPTY_NODE, value: rootValue }]]);
}

/**
 * Converts the nodes of a snapshot command into a tree.
 */
export function snapshotToTree(nodes: Record<NodeId, Node>): NodeTree {
  const tree = new Map<NodeId, NodeData>();

  for (const [id, node] of Object.entries<Partial<Node>>(nodes)) {
    // Alias nodes have no children of their own. They are only created by
    // commands that this client never sends, so they are simply ignored.
    if (!node.listChildren) {
      continue;
    }

    tree.set(id, {
      ...('value' in node ? { value: node.value } : {}),
      listChildren: [...node.listChildren],
      mapChildren: { ...node.mapChildren },
      parent: node.parent ?? null,
      lastUpdate: node.lastUpdate ?? null,
      scopeOwner: node.scopeOwner ?? null,
    });
  }

  return tree;
}

/**
 * Checks whether the given node exists and has a value, which can also be
 * `null`.
 */
export function hasNodeValue(tree: NodeTree, nodeId: NodeId): boolean {
  const node = tree.get(nodeId);
  return node !== undefined && 'value' in node;
}

/**
 * Gets the value of the given node, or `undefined` if there is no such node.
 */
export function getNodeValue(tree: NodeTree, nodeId: NodeId): unknown {
  return tree.get(nodeId)?.value;
}

/**
 * Gets the ids of the list children of the given node.
 */
export function getListChildren(tree: NodeTree, nodeId: NodeId): readonly NodeId[] {
  return tree.get(nodeId)?.listChildren ?? [];
}

/**
 * Gets the map children of the given node, keyed by the map key.
 */
export function getMapChildren(tree: NodeTree, nodeId: NodeId): Readonly<Record<string, NodeId>> {
  return tree.get(nodeId)?.mapChildren ?? {};
}

/**
 * Compares two values the same way as the server does, i.e. based on JSON
 * equality rather than on identity.
 */
function jsonEquals(a: unknown, b: unknown): boolean {
  // A missing value is the same as a JSON null for the server
  if (Object.is(a ?? null, b ?? null)) {
    return true;
  }

  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => jsonEquals(item, b[i]))
    );
  }

  const entries = Object.entries(a);
  return (
    entries.length === Object.keys(b).length &&
    entries.every(([key, value]) => key in b && jsonEquals(value, (b as Record<string, unknown>)[key]))
  );
}

function findIndexAfter(children: readonly NodeId[], after: NodeId, before: NodeId | null | undefined): number {
  let index: number;

  if (after === EDGE) {
    // After the edge means insert first
    index = 0;
  } else {
    const indexOf = children.indexOf(after);
    if (indexOf === -1) {
      return -1;
    }
    index = indexOf + 1;
  }

  if (before != null) {
    // Both ends are defined, so the other end has to match as well
    const atPosition = index < children.length ? children[index] : EDGE;
    if (atPosition !== before) {
      return -1;
    }
  }

  return index;
}

/**
 * Finds the index at which a child should be inserted into the given list of
 * children, or -1 if the position cannot be satisfied.
 * <p>
 * This mirrors `MutableTreeRevision#findInsertIndex` on the server so that an
 * optimistically applied insert ends up in the same place as the confirmed one.
 */
export function findInsertIndex(children: readonly NodeId[], position: ListPosition): number {
  const { after, before } = position;

  if (after != null) {
    return findIndexAfter(children, after, before);
  }

  if (before == null) {
    // Neither end defined is not a valid position
    return -1;
  }

  if (before === EDGE) {
    // Before the edge means insert last
    return children.length;
  }

  return children.indexOf(before);
}

function removeSubtree(nodes: Map<NodeId, NodeData>, nodeId: NodeId): void {
  const node = nodes.get(nodeId);
  if (!node) {
    return;
  }

  nodes.delete(nodeId);

  for (const childId of node.listChildren) {
    removeSubtree(nodes, childId);
  }
  for (const childId of Object.values(node.mapChildren)) {
    removeSubtree(nodes, childId);
  }
}

/**
 * Removes the given node from the children of its parent, leaving the node
 * itself and its own children in place. Returns `false` if the node cannot be
 * detached, like `ResultBuilder#detach` on the server.
 */
function unlink(nodes: Map<NodeId, NodeData>, nodeId: NodeId, commandId: Id): boolean {
  // The root node id is an empty string, so the parent has to be compared
  // against null explicitly
  const node = nodes.get(nodeId);
  if (nodeId === ROOT || node?.parent == null) {
    return false;
  }

  const parent = nodes.get(node.parent);
  if (!parent) {
    return false;
  }

  const mapKey = Object.entries(parent.mapChildren).find(([, childId]) => childId === nodeId)?.[0];

  if (mapKey !== undefined) {
    const { [mapKey]: _detached, ...mapChildren } = parent.mapChildren;
    nodes.set(node.parent, { ...parent, mapChildren, lastUpdate: commandId });
  } else {
    nodes.set(node.parent, {
      ...parent,
      listChildren: parent.listChildren.filter((childId) => childId !== nodeId),
      lastUpdate: commandId,
    });
  }

  return true;
}

function detach(nodes: Map<NodeId, NodeData>, nodeId: NodeId, commandId: Id): boolean {
  if (!unlink(nodes, nodeId, commandId)) {
    return false;
  }
  removeSubtree(nodes, nodeId);
  return true;
}

function isSelfOrAncestor(nodes: ReadonlyMap<NodeId, NodeData>, candidate: NodeId, nodeId: NodeId): boolean {
  let ancestor: NodeId | null | undefined = nodeId;
  while (ancestor != null) {
    if (ancestor === candidate) {
      return true;
    }
    ancestor = nodes.get(ancestor)?.parent;
  }
  return false;
}

/**
 * Describes attaching a node that has been created or unlinked by a command
 * to a new parent.
 */
type Attachment = Readonly<{
  parentId: NodeId;
  childId: NodeId;
  commandId: Id;
}>;

/**
 * Attaches a node to a new parent, using the given function to update the
 * children of the parent. Returns `false` if the node cannot be attached
 * there.
 */
function attach(
  nodes: Map<NodeId, NodeData>,
  { parentId, childId, commandId }: Attachment,
  addChild: (parent: NodeData) => NodeData | null,
): boolean {
  const parent = nodes.get(parentId);
  const child = nodes.get(childId);
  if (!parent || !child || isSelfOrAncestor(nodes, childId, parentId)) {
    return false;
  }

  const updated = addChild(parent);
  if (!updated) {
    return false;
  }

  nodes.set(parentId, { ...updated, lastUpdate: commandId });
  // The child keeps its own last update, the same way as on the server
  nodes.set(childId, { ...child, parent: parentId });
  return true;
}

function attachAt(nodes: Map<NodeId, NodeData>, attachment: Attachment, position: ListPosition): boolean {
  return attach(nodes, attachment, (parent) => {
    const index = findInsertIndex(parent.listChildren, position);
    if (index === -1) {
      return null;
    }
    return {
      ...parent,
      listChildren: [...parent.listChildren.slice(0, index), attachment.childId, ...parent.listChildren.slice(index)],
    };
  });
}

function attachAs(nodes: Map<NodeId, NodeData>, attachment: Attachment, key: string): boolean {
  return attach(nodes, attachment, (parent) =>
    key in parent.mapChildren ? null : { ...parent, mapChildren: { ...parent.mapChildren, [key]: attachment.childId } },
  );
}

/**
 * Creates a new detached node for a command that creates one, i.e. with the
 * id of the command. Returns `null` if the node already exists.
 */
function createNode(
  tree: NodeTree,
  command: SignalCommand,
  value: unknown,
  scopeOwner: Id | null | undefined,
): Map<NodeId, NodeData> | null {
  if (tree.has(command.commandId)) {
    return null;
  }

  return new Map(tree).set(command.commandId, {
    ...EMPTY_NODE,
    value,
    lastUpdate: command.commandId,
    scopeOwner: scopeOwner ?? null,
  });
}

function created(parentId: NodeId, command: SignalCommand): Attachment {
  return { parentId, childId: command.commandId, commandId: command.commandId };
}

function moved(parentId: NodeId, command: AdoptAtCommand | AdoptAsCommand): Attachment {
  return { parentId, childId: command.childId, commandId: command.commandId };
}

function withNode(tree: NodeTree, nodeId: NodeId, node: NodeData): NodeTree {
  return new Map(tree).set(nodeId, node);
}

/**
 * Checks that the child is at the expected position, like
 * `MutableTreeRevision#handlePositionCondition`: the `after` sibling has to be
 * right before the child, and the `before` sibling right after it, with the
 * edge meaning that the child is first or last.
 */
function applyPositionCondition(tree: NodeTree, node: NodeData, command: PositionCondition): NodeTree | null {
  const children = node.listChildren;
  const index = children.indexOf(command.childId);
  if (index === -1) {
    return null;
  }

  const { after, before } = command.expectedPosition;

  if (after != null && (after === EDGE ? index !== 0 : children[index - 1] !== after)) {
    return null;
  }

  if (before != null && (before === EDGE ? index !== children.length - 1 : children[index + 1] !== before)) {
    return null;
  }

  return tree;
}

function applyKeyCondition(tree: NodeTree, node: NodeData, command: KeyCondition): NodeTree | null {
  const actual = node.mapChildren[command.key] as NodeId | undefined;
  const expected = command.expectedChild;

  let matches: boolean;
  if (expected == null) {
    matches = actual !== undefined;
  } else if (expected === ZERO) {
    matches = actual === undefined;
  } else {
    matches = actual === expected;
  }

  return matches ? tree : null;
}

function applyIncrement(tree: NodeTree, nodeId: NodeId, node: NodeData, command: IncrementCommand): NodeTree | null {
  // An absent value is treated as zero, just like on the server
  const current = node.value ?? 0;
  if (typeof current !== 'number') {
    return null;
  }
  return withNode(tree, nodeId, { ...node, value: current + command.delta, lastUpdate: command.commandId });
}

function applyClear(tree: NodeTree, nodeId: NodeId, node: NodeData, commandId: Id): NodeTree {
  const children = [...node.listChildren, ...Object.values(node.mapChildren)];
  if (children.length === 0) {
    return tree;
  }

  const nodes = new Map(tree);
  for (const childId of children) {
    removeSubtree(nodes, childId);
  }
  // Clearing only detaches the children, the value of the node is kept
  nodes.set(nodeId, { ...node, listChildren: [], mapChildren: {}, lastUpdate: commandId });

  return nodes;
}

function applyInsert(tree: NodeTree, nodeId: NodeId, command: InsertCommand<unknown>): NodeTree | null {
  const nodes = createNode(tree, command, command.value, command.scopeOwner);
  return nodes && attachAt(nodes, created(nodeId, command), command.position) ? nodes : null;
}

function applyPut(tree: NodeTree, nodeId: NodeId, node: NodeData, command: PutCommand<unknown>): NodeTree | null {
  if (command.key in node.mapChildren) {
    // Putting to an existing key updates the value of the existing child
    // instead of creating a new node, which keeps the child signal stable
    const existingId = node.mapChildren[command.key];
    const existing = tree.get(existingId);
    return existing
      ? withNode(tree, existingId, { ...existing, value: command.value, lastUpdate: command.commandId })
      : null;
  }

  const nodes = createNode(tree, command, command.value, null);
  return nodes && attachAs(nodes, created(nodeId, command), command.key) ? nodes : null;
}

function applyPutIfAbsent(
  tree: NodeTree,
  nodeId: NodeId,
  node: NodeData,
  command: PutIfAbsentCommand<unknown>,
): NodeTree | null {
  if (command.key in node.mapChildren) {
    // The existing entry is kept as it is
    return tree;
  }

  const nodes = createNode(tree, command, command.value, command.scopeOwner);
  return nodes && attachAs(nodes, created(nodeId, command), command.key) ? nodes : null;
}

function applyRemoveByKey(tree: NodeTree, node: NodeData, command: RemoveByKeyCommand): NodeTree | null {
  if (!(command.key in node.mapChildren)) {
    return null;
  }

  const nodes = new Map(tree);
  return detach(nodes, node.mapChildren[command.key], command.commandId) ? nodes : null;
}

function applyRemove(tree: NodeTree, nodeId: NodeId, node: NodeData, command: RemoveCommand): NodeTree | null {
  // Without an expected parent, the node is removed from whatever parent it
  // has, the same way as on the server
  if (command.expectedParentId != null && node.parent !== command.expectedParentId) {
    return null;
  }

  const nodes = new Map(tree);
  return detach(nodes, nodeId, command.commandId) ? nodes : null;
}

function applyAdoptAt(tree: NodeTree, nodeId: NodeId, command: AdoptAtCommand): NodeTree | null {
  const nodes = new Map(tree);
  // The child is moved rather than removed, so its own children are kept
  return unlink(nodes, command.childId, command.commandId) && attachAt(nodes, moved(nodeId, command), command.position)
    ? nodes
    : null;
}

function applyAdoptAs(tree: NodeTree, nodeId: NodeId, command: AdoptAsCommand): NodeTree | null {
  const nodes = new Map(tree);
  return unlink(nodes, command.childId, command.commandId) && attachAs(nodes, moved(nodeId, command), command.key)
    ? nodes
    : null;
}

function applyClearOwner(tree: NodeTree, command: ClearOwnerCommand): NodeTree {
  const nodes = new Map(tree);

  for (const [id, node] of tree) {
    // A node can already be gone along with an owned ancestor
    if (node.scopeOwner === command.ownerId && nodes.has(id)) {
      detach(nodes, id, command.commandId);
    }
  }

  return nodes;
}

function applyCondition(tree: NodeTree, node: NodeData, command: SignalCommand): NodeTree | null | undefined {
  if (isValueCondition(command)) {
    return jsonEquals(node.value, command.expectedValue) ? tree : null;
  }

  if (isPositionCondition(command)) {
    return applyPositionCondition(tree, node, command);
  }

  if (isKeyCondition(command)) {
    return applyKeyCondition(tree, node, command);
  }

  if (isLastUpdateCondition(command)) {
    return node.lastUpdate === command.expectedLastUpdate ? tree : null;
  }

  return undefined;
}

function applyMapCommand(
  tree: NodeTree,
  nodeId: NodeId,
  node: NodeData,
  command: SignalCommand,
): NodeTree | null | undefined {
  if (isPutCommand(command)) {
    return applyPut(tree, nodeId, node, command);
  }

  if (isPutIfAbsentCommand(command)) {
    return applyPutIfAbsent(tree, nodeId, node, command);
  }

  if (isRemoveByKeyCommand(command)) {
    return applyRemoveByKey(tree, node, command);
  }

  if (isAdoptAsCommand(command)) {
    return applyAdoptAs(tree, nodeId, command);
  }

  return undefined;
}

function applyNodeCommand(
  tree: NodeTree,
  nodeId: NodeId,
  node: NodeData,
  command: SignalCommand,
): NodeTree | null | undefined {
  if (isSetCommand(command)) {
    return withNode(tree, nodeId, { ...node, value: command.value, lastUpdate: command.commandId });
  }

  if (isIncrementCommand(command)) {
    return applyIncrement(tree, nodeId, node, command);
  }

  if (isClearCommand(command)) {
    return applyClear(tree, nodeId, node, command.commandId);
  }

  if (isInsertCommand(command)) {
    return applyInsert(tree, nodeId, command);
  }

  if (isRemoveCommand(command)) {
    return applyRemove(tree, nodeId, node, command);
  }

  if (isAdoptAtCommand(command)) {
    return applyAdoptAt(tree, nodeId, command);
  }

  return applyCondition(tree, node, command) ?? applyMapCommand(tree, nodeId, node, command);
}

/**
 * Applies a command to a tree and returns the resulting tree, or `null` if the
 * command is not applicable to the tree. A command of an unknown type is not
 * applicable to any tree.
 * <p>
 * The logic here mirrors `MutableTreeRevision` on the server. Most importantly,
 * a node created by a command gets the id of the command that created it, which
 * is what makes an optimistically created node converge with the confirmed one
 * and makes it possible to target the new node before the server has confirmed
 * its creation.
 */
export function applyCommand(tree: NodeTree, command: SignalCommand): NodeTree | null {
  if (isTransactionCommand(command)) {
    // A transaction is applied atomically: either all of it or none of it
    let result: NodeTree = tree;

    for (const nested of command.commands) {
      const next = applyCommand(result, nested);
      if (!next) {
        return null;
      }
      result = next;
    }

    return result;
  }

  if (isSnapshotCommand(command)) {
    return snapshotToTree(command.nodes);
  }

  // The server doesn't necessarily send the root as the target of a command
  // that isn't about any single node
  if (isClearOwnerCommand(command)) {
    return applyClearOwner(tree, command);
  }

  const nodeId = command.targetNodeId;
  const node = tree.get(nodeId);
  if (!node) {
    return null;
  }

  return applyNodeCommand(tree, nodeId, node, command) ?? null;
}
