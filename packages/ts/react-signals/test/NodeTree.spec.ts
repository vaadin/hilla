import { describe, expect, it } from 'vitest';
import {
  createAdoptAtCommand,
  createClearCommand,
  createIncrementCommand,
  createInsertCommand,
  createPositionCondition,
  createPutCommand,
  createRemoveByKeyCommand,
  createRemoveCommand,
  createSetCommand,
  createSnapshotCommand,
  createTransactionCommand,
  createValueCondition,
  ListPosition,
  type AdoptAsCommand,
  type ClearOwnerCommand,
  type KeyCondition,
  type LastUpdateCondition,
  type Node,
  type PutIfAbsentCommand,
  type RemoveCommand,
  type SignalCommand,
} from '../src/commands.js';
import {
  applyCommand,
  emptyTree,
  findInsertIndex,
  getListChildren,
  getMapChildren,
  getNodeValue,
  ROOT,
  type NodeTree,
} from '../src/NodeTree.js';

function node(overrides: Partial<Node> = {}): Node {
  return {
    '@type': 'ValueSignal',
    parent: null,
    lastUpdate: null,
    scopeOwner: null,
    listChildren: [],
    mapChildren: {},
    ...overrides,
  };
}

function apply(tree: NodeTree, ...commands: readonly SignalCommand[]): NodeTree {
  let result = tree;

  for (const command of commands) {
    const next = applyCommand(result, command);
    expect(next, `command ${command['@type']} was expected to apply`).to.not.be.null;
    result = next!;
  }

  return result;
}

describe('@vaadin/hilla-react-signals', () => {
  describe('NodeTree', () => {
    it('should start with an empty root node', () => {
      const tree = emptyTree();

      expect(getNodeValue(tree, ROOT)).to.be.undefined;
      expect(getListChildren(tree, ROOT)).to.deep.equal([]);
      expect(getMapChildren(tree, ROOT)).to.deep.equal({});
    });

    it('should not mutate the tree it applies a command to', () => {
      const tree = emptyTree();
      const updated = apply(tree, createSetCommand(ROOT, 'value'));

      expect(getNodeValue(tree, ROOT)).to.be.undefined;
      expect(getNodeValue(updated, ROOT)).to.equal('value');
    });

    it('should reject a command that targets an unknown node', () => {
      expect(applyCommand(emptyTree(), createSetCommand('missing', 'value'))).to.be.null;
    });

    describe('value commands', () => {
      it('should set a value', () => {
        const tree = apply(emptyTree(), createSetCommand(ROOT, { name: 'Alice' }));
        expect(getNodeValue(tree, ROOT)).to.deep.equal({ name: 'Alice' });
      });

      it('should treat an absent value as zero when incrementing', () => {
        const tree = apply(emptyTree(), createIncrementCommand(ROOT, 5));
        expect(getNodeValue(tree, ROOT)).to.equal(5);
      });

      it('should add up increments', () => {
        const tree = apply(emptyTree(), createIncrementCommand(ROOT, 5), createIncrementCommand(ROOT, -2));
        expect(getNodeValue(tree, ROOT)).to.equal(3);
      });

      it('should reject incrementing a non-numeric value', () => {
        const tree = apply(emptyTree(), createSetCommand(ROOT, 'text'));
        expect(applyCommand(tree, createIncrementCommand(ROOT, 1))).to.be.null;
      });

      it('should compare condition values based on their content', () => {
        const tree = apply(emptyTree(), createSetCommand(ROOT, { name: 'Alice' }));

        expect(applyCommand(tree, createValueCondition(ROOT, { name: 'Alice' }))).to.equal(tree);
        expect(applyCommand(tree, createValueCondition(ROOT, { name: 'Bob' }))).to.be.null;
      });

      it('should compare a missing value as null', () => {
        const tree = emptyTree();

        expect(applyCommand(tree, createValueCondition(ROOT, null))).to.equal(tree);
        expect(applyCommand(tree, createValueCondition(ROOT, 0))).to.be.null;
      });
    });

    describe('list commands', () => {
      it('should use the command id as the id of the inserted node', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const tree = apply(emptyTree(), insert);

        expect(getListChildren(tree, ROOT)).to.deep.equal([insert.commandId]);
        expect(getNodeValue(tree, insert.commandId)).to.equal('Alice');
        expect(tree.get(insert.commandId)?.parent).to.equal(ROOT);
      });

      it('should insert at the requested position', () => {
        const first = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const last = createInsertCommand(ROOT, 'Bob', ListPosition.last());
        const middle = createInsertCommand(ROOT, 'Charlie', ListPosition.after({ id: first.commandId }));
        const head = createInsertCommand(ROOT, 'Dave', ListPosition.first());

        const tree = apply(emptyTree(), first, last, middle, head);

        expect(getListChildren(tree, ROOT).map((id) => getNodeValue(tree, id))).to.deep.equal([
          'Dave',
          'Alice',
          'Charlie',
          'Bob',
        ]);
      });

      it('should reject an insert relative to an unknown sibling', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.after({ id: 'missing' }));
        expect(applyCommand(emptyTree(), insert)).to.be.null;
      });

      it('should remove a child and detach it from its parent', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        let tree = apply(emptyTree(), insert);

        tree = apply(tree, createRemoveCommand(insert.commandId, ROOT));

        expect(getListChildren(tree, ROOT)).to.deep.equal([]);
        expect(tree.has(insert.commandId)).to.be.false;
      });

      it('should reject removing a child of another parent', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const tree = apply(emptyTree(), insert);

        expect(applyCommand(tree, createRemoveCommand(insert.commandId, 'other'))).to.be.null;
      });

      it('should reject removing the root node', () => {
        expect(applyCommand(emptyTree(), createRemoveCommand(ROOT, ROOT))).to.be.null;
      });

      it('should move a child without losing its own children', () => {
        const first = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const second = createInsertCommand(ROOT, 'Bob', ListPosition.last());
        let tree = apply(emptyTree(), first, second);

        const grandChild = createInsertCommand(first.commandId, 'Grandchild', ListPosition.last());
        tree = apply(tree, grandChild);

        tree = apply(tree, createAdoptAtCommand(ROOT, first.commandId, ListPosition.last()));

        expect(getListChildren(tree, ROOT)).to.deep.equal([second.commandId, first.commandId]);
        expect(getListChildren(tree, first.commandId)).to.deep.equal([grandChild.commandId]);
        expect(getNodeValue(tree, grandChild.commandId)).to.equal('Grandchild');
      });

      it('should check the position of a child the same way as the server', () => {
        const [a, b, c] = ['A', 'B', 'C'].map((value) => createInsertCommand(ROOT, value, ListPosition.last()));
        const tree = apply(emptyTree(), a, b, c);
        const check = (childId: string, position: ListPosition) =>
          applyCommand(tree, createPositionCondition(ROOT, childId, position));

        expect(check(a.commandId, ListPosition.first())).to.equal(tree);
        expect(check(b.commandId, ListPosition.first())).to.be.null;
        expect(check(c.commandId, ListPosition.last())).to.equal(tree);
        expect(check(b.commandId, ListPosition.last())).to.be.null;
        expect(check(b.commandId, ListPosition.after({ id: a.commandId }))).to.equal(tree);
        expect(check(c.commandId, ListPosition.after({ id: a.commandId }))).to.be.null;
        expect(check(b.commandId, ListPosition.before({ id: c.commandId }))).to.equal(tree);
        expect(check(a.commandId, ListPosition.before({ id: c.commandId }))).to.be.null;
        expect(check(b.commandId, ListPosition.between({ id: a.commandId }, { id: c.commandId }))).to.equal(tree);
        expect(check(a.commandId, ListPosition.between(null, { id: b.commandId }))).to.equal(tree);
        expect(check(b.commandId, ListPosition.between({ id: a.commandId }, null))).to.be.null;
        expect(check('missing', ListPosition.first())).to.be.null;
      });

      it('should remove a child from any parent when no parent is expected', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        let tree = apply(emptyTree(), insert);

        const remove: RemoveCommand = { ...createRemoveCommand(insert.commandId, ROOT), expectedParentId: null };
        tree = apply(tree, remove);

        expect(getListChildren(tree, ROOT)).to.deep.equal([]);
        expect(tree.has(insert.commandId)).to.be.false;
      });

      it('should reject moving a node under its own descendant', () => {
        const parent = createInsertCommand(ROOT, 'Parent', ListPosition.last());
        const child = createInsertCommand(parent.commandId, 'Child', ListPosition.last());
        const tree = apply(emptyTree(), parent, child);

        expect(applyCommand(tree, createAdoptAtCommand(child.commandId, parent.commandId, ListPosition.last()))).to.be
          .null;
        const adoptAs: AdoptAsCommand = {
          commandId: 'adopt-as',
          '@type': 'as',
          targetNodeId: child.commandId,
          childId: parent.commandId,
          key: 'key',
        };
        expect(applyCommand(tree, adoptAs)).to.be.null;
      });
    });

    describe('commands submitted on the server', () => {
      it('should put a value only if the key is absent', () => {
        const putAbsent: PutIfAbsentCommand<string> = {
          commandId: 'put-absent',
          '@type': 'putAbsent',
          targetNodeId: ROOT,
          key: 'name',
          value: 'Alice',
          scopeOwner: null,
        };
        let tree = apply(emptyTree(), putAbsent);
        expect(getMapChildren(tree, ROOT)).to.deep.equal({ name: putAbsent.commandId });
        expect(getNodeValue(tree, putAbsent.commandId)).to.equal('Alice');

        const ignored = { ...putAbsent, commandId: 'other', value: 'Bob' };
        tree = apply(tree, ignored);
        expect(getMapChildren(tree, ROOT)).to.deep.equal({ name: putAbsent.commandId });
        expect(getNodeValue(tree, putAbsent.commandId)).to.equal('Alice');
      });

      it('should move a child to a map key', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const other = createInsertCommand(ROOT, 'Bob', ListPosition.last());
        let tree = apply(emptyTree(), insert, other);

        const adoptAs: AdoptAsCommand = {
          commandId: 'adopt-as',
          '@type': 'as',
          targetNodeId: ROOT,
          childId: insert.commandId,
          key: 'name',
        };
        tree = apply(tree, adoptAs);

        expect(getListChildren(tree, ROOT)).to.deep.equal([other.commandId]);
        expect(getMapChildren(tree, ROOT)).to.deep.equal({ name: insert.commandId });
        // A key that is in use can't be taken by another child
        const adoptOther: AdoptAsCommand = { ...adoptAs, commandId: 'again', childId: other.commandId };
        expect(applyCommand(tree, adoptOther)).to.be.null;
      });

      it('should check the child of a map key', () => {
        const put = createPutCommand(ROOT, 'name', 'Alice');
        const tree = apply(emptyTree(), put);
        const check = (key: string, expectedChild: string | null) => {
          const condition: KeyCondition = { commandId: 'key', '@type': 'key', targetNodeId: ROOT, key, expectedChild };
          return applyCommand(tree, condition);
        };

        expect(check('name', null)).to.equal(tree);
        expect(check('other', null)).to.be.null;
        expect(check('other', '')).to.equal(tree);
        expect(check('name', '')).to.be.null;
        expect(check('name', put.commandId)).to.equal(tree);
        expect(check('name', 'other')).to.be.null;
      });

      it('should track the command that last updated a node', () => {
        const lastUpdateOf = (tree: NodeTree, targetNodeId: string, expectedLastUpdate: string) => {
          const condition: LastUpdateCondition = {
            commandId: 'last',
            '@type': 'last',
            targetNodeId,
            expectedLastUpdate,
          };
          return applyCommand(tree, condition) === tree;
        };

        const set = createSetCommand(ROOT, 'value');
        const parent = createInsertCommand(ROOT, 'Parent', ListPosition.last());
        const child = createInsertCommand(parent.commandId, 'Child', ListPosition.last());
        let tree = apply(emptyTree(), set, parent, child);

        // Inserting a child updates the parent as well
        expect(lastUpdateOf(tree, ROOT, parent.commandId)).to.be.true;
        expect(lastUpdateOf(tree, ROOT, set.commandId)).to.be.false;
        expect(lastUpdateOf(tree, parent.commandId, child.commandId)).to.be.true;
        expect(lastUpdateOf(tree, child.commandId, child.commandId)).to.be.true;

        // Moving a child updates both parents but not the child itself
        const move = createAdoptAtCommand(ROOT, child.commandId, ListPosition.last());
        tree = apply(tree, move);
        expect(lastUpdateOf(tree, ROOT, move.commandId)).to.be.true;
        expect(lastUpdateOf(tree, parent.commandId, move.commandId)).to.be.true;
        expect(lastUpdateOf(tree, child.commandId, child.commandId)).to.be.true;

        // Removing a child updates its parent
        const remove = createRemoveCommand(child.commandId, ROOT);
        tree = apply(tree, remove);
        expect(lastUpdateOf(tree, ROOT, remove.commandId)).to.be.true;
      });

      it('should remove the nodes of a scope owner', () => {
        const owned = { ...createInsertCommand(ROOT, 'Alice', ListPosition.last()), scopeOwner: 'owner' };
        const kept = createInsertCommand(ROOT, 'Bob', ListPosition.last());
        let tree = apply(emptyTree(), owned, kept);

        const clearOwner: ClearOwnerCommand = {
          commandId: 'clear-owner',
          '@type': 'clearOwner',
          targetNodeId: ROOT,
          ownerId: 'owner',
        };
        tree = apply(tree, clearOwner);

        expect(getListChildren(tree, ROOT)).to.deep.equal([kept.commandId]);
        expect(tree.has(owned.commandId)).to.be.false;
      });

      it('should not apply a command of an unknown type', () => {
        expect(applyCommand(emptyTree(), { commandId: 'unknown', '@type': 'unknown', targetNodeId: ROOT })).to.be.null;
      });
    });

    describe('map commands', () => {
      it('should use the command id as the id of a node added with a new key', () => {
        const put = createPutCommand(ROOT, 'name', 'Alice');
        const tree = apply(emptyTree(), put);

        expect(getMapChildren(tree, ROOT)).to.deep.equal({ name: put.commandId });
        expect(getNodeValue(tree, put.commandId)).to.equal('Alice');
      });

      it('should update the existing node when putting to an existing key', () => {
        const put = createPutCommand(ROOT, 'name', 'Alice');
        let tree = apply(emptyTree(), put);

        tree = apply(tree, createPutCommand(ROOT, 'name', 'Bob'));

        // The node of the entry is kept so that the child signal stays valid
        expect(getMapChildren(tree, ROOT)).to.deep.equal({ name: put.commandId });
        expect(getNodeValue(tree, put.commandId)).to.equal('Bob');
      });

      it('should remove an entry by key', () => {
        const put = createPutCommand(ROOT, 'name', 'Alice');
        let tree = apply(emptyTree(), put);

        tree = apply(tree, createRemoveByKeyCommand(ROOT, 'name'));

        expect(getMapChildren(tree, ROOT)).to.deep.equal({});
        expect(tree.has(put.commandId)).to.be.false;
      });

      it('should reject removing an unknown key', () => {
        expect(applyCommand(emptyTree(), createRemoveByKeyCommand(ROOT, 'missing'))).to.be.null;
      });
    });

    describe('clear', () => {
      it('should detach all children but keep the value of the node', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const put = createPutCommand(ROOT, 'name', 'Bob');
        let tree = apply(emptyTree(), createSetCommand(ROOT, 'kept'), insert, put);

        tree = apply(tree, createClearCommand(ROOT));

        expect(getListChildren(tree, ROOT)).to.deep.equal([]);
        expect(getMapChildren(tree, ROOT)).to.deep.equal({});
        expect(tree.has(insert.commandId)).to.be.false;
        expect(tree.has(put.commandId)).to.be.false;
        expect(getNodeValue(tree, ROOT)).to.equal('kept');
      });

      it('should accept clearing a node without children', () => {
        const tree = emptyTree();
        expect(applyCommand(tree, createClearCommand(ROOT))).to.equal(tree);
      });
    });

    describe('transaction', () => {
      it('should apply all commands of a transaction', () => {
        const insert = createInsertCommand(ROOT, 'Alice', ListPosition.last());
        const tree = apply(emptyTree(), createTransactionCommand([createSetCommand(ROOT, 'value'), insert]));

        expect(getNodeValue(tree, ROOT)).to.equal('value');
        expect(getListChildren(tree, ROOT)).to.deep.equal([insert.commandId]);
      });

      it('should apply none of the commands when one of them fails', () => {
        const transaction = createTransactionCommand([
          createSetCommand(ROOT, 'value'),
          createSetCommand('missing', 'value'),
        ]);

        expect(applyCommand(emptyTree(), transaction)).to.be.null;
      });
    });

    describe('snapshot', () => {
      it('should replace the whole tree', () => {
        const tree = apply(emptyTree(), createSetCommand(ROOT, 'replaced'));

        const snapshot = apply(
          tree,
          createSnapshotCommand({
            '': node({ listChildren: ['child'] }),
            child: node({ parent: '', value: 'Alice' }),
          }),
        );

        expect(getNodeValue(snapshot, ROOT)).to.be.undefined;
        expect(getListChildren(snapshot, ROOT)).to.deep.equal(['child']);
        expect(getNodeValue(snapshot, 'child')).to.equal('Alice');
      });

      it('should ignore alias nodes', () => {
        const snapshot = apply(
          emptyTree(),
          createSnapshotCommand({
            '': node({ listChildren: ['child'] }),
            child: node({ parent: '', value: 'Alice' }),
            alias: { '@type': 'Alias', target: 'child' } as unknown as Node,
          }),
        );

        expect(snapshot.has('alias')).to.be.false;
        expect(getNodeValue(snapshot, 'child')).to.equal('Alice');
      });
    });

    describe('findInsertIndex', () => {
      it('should resolve the edges of the list', () => {
        expect(findInsertIndex(['a', 'b'], ListPosition.first())).to.equal(0);
        expect(findInsertIndex(['a', 'b'], ListPosition.last())).to.equal(2);
      });

      it('should resolve a position relative to a child', () => {
        expect(findInsertIndex(['a', 'b'], ListPosition.after({ id: 'a' }))).to.equal(1);
        expect(findInsertIndex(['a', 'b'], ListPosition.before({ id: 'b' }))).to.equal(1);
        expect(findInsertIndex(['a', 'b'], ListPosition.between({ id: 'a' }, { id: 'b' }))).to.equal(1);
      });

      it('should not resolve a position that cannot be satisfied', () => {
        expect(findInsertIndex(['a', 'b'], ListPosition.after({ id: 'missing' }))).to.equal(-1);
        expect(findInsertIndex(['a', 'b'], ListPosition.between({ id: 'a' }, { id: 'missing' }))).to.equal(-1);
        expect(findInsertIndex(['a', 'b'], { after: null, before: null })).to.equal(-1);
      });
    });
  });
});
