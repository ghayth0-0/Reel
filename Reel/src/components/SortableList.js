import { useCallback } from 'react';
import { View } from 'react-native';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

function SortableItem({ id, index, renderItem }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(id) });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition || undefined,
    position: 'relative',
    zIndex: isDragging ? 50 : undefined,
    opacity: isDragging ? 0.92 : 1,
  };
  const handleProps = { ...attributes, ...listeners, className: 'reel-dnd-handle', 'data-pe': 'auto' };
  return (
    <View ref={setNodeRef} style={style} className="reel-dnd-row" data-sortable-id={String(id)}>
      {renderItem(index, handleProps)}
    </View>
  );
}

export default function SortableList({ ids, onReorder, renderItem, enabled = true }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const keyList = (ids || []).map(String);
  const handleDragEnd = useCallback(({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = keyList.indexOf(String(active.id));
    const to = keyList.indexOf(String(over.id));
    if (from < 0 || to < 0 || from === to) return;
    onReorder(from, to);
  }, [keyList.join('|'), onReorder]);

  if (!enabled) {
    return <View>{keyList.map((id, i) => <View key={id}>{renderItem(i, null)}</View>)}</View>;
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={keyList} strategy={verticalListSortingStrategy}>
        <View>
          {keyList.map((id, i) => <SortableItem key={id} id={id} index={i} renderItem={renderItem} />)}
        </View>
      </SortableContext>
    </DndContext>
  );
}

export { arrayMove };
