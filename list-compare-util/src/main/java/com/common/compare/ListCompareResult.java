package com.common.compare;

import java.util.Collections;
import java.util.List;
import java.util.Objects;

/**
 * Diff result of two lists: insert / update / delete.
 *
 * @param <T> entity type
 */
public final class ListCompareResult<T> {

    private final List<T> toInsert;
    private final List<T> toUpdate;
    private final List<T> toDelete;
    private final List<ChangedItem<T>> changedItems;

    public ListCompareResult(List<T> toInsert,
                             List<T> toUpdate,
                             List<T> toDelete,
                             List<ChangedItem<T>> changedItems) {
        this.toInsert = toInsert == null ? Collections.emptyList() : toInsert;
        this.toUpdate = toUpdate == null ? Collections.emptyList() : toUpdate;
        this.toDelete = toDelete == null ? Collections.emptyList() : toDelete;
        this.changedItems = changedItems == null ? Collections.emptyList() : changedItems;
    }

    /**
     * Keys only exist in the pulled (remote) list.
     */
    public List<T> getToInsert() {
        return toInsert;
    }

    /**
     * Keys exist on both sides but business content differs.
     * Values are remote objects; local id is filled when {@link CompareOptions#isFillLocalId()} is true.
     */
    public List<T> getToUpdate() {
        return toUpdate;
    }

    /**
     * Keys only exist in the local database list.
     */
    public List<T> getToDelete() {
        return toDelete;
    }

    /**
     * Update pairs with both local and remote objects, aligned with {@link #getToUpdate()}.
     */
    public List<ChangedItem<T>> getChangedItems() {
        return changedItems;
    }

    public boolean hasChanges() {
        return !toInsert.isEmpty() || !toUpdate.isEmpty() || !toDelete.isEmpty();
    }

    public int changeCount() {
        return toInsert.size() + toUpdate.size() + toDelete.size();
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof ListCompareResult)) {
            return false;
        }
        ListCompareResult<?> that = (ListCompareResult<?>) o;
        return Objects.equals(toInsert, that.toInsert)
                && Objects.equals(toUpdate, that.toUpdate)
                && Objects.equals(toDelete, that.toDelete)
                && Objects.equals(changedItems, that.changedItems);
    }

    @Override
    public int hashCode() {
        return Objects.hash(toInsert, toUpdate, toDelete, changedItems);
    }

    @Override
    public String toString() {
        return "ListCompareResult{toInsert=" + toInsert.size()
                + ", toUpdate=" + toUpdate.size()
                + ", toDelete=" + toDelete.size() + '}';
    }
}
