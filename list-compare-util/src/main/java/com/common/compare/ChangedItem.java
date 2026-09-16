package com.common.compare;

import java.util.Objects;

/**
 * A pair of local and remote objects that share the same unique key
 * but differ in business content.
 *
 * @param <T> entity type
 */
public final class ChangedItem<T> {

    private final T local;
    private final T remote;

    public ChangedItem(T local, T remote) {
        this.local = local;
        this.remote = remote;
    }

    /**
     * Existing record in the local database (usually has primary key and audit fields).
     */
    public T getLocal() {
        return local;
    }

    /**
     * Pulled record with the latest business values.
     */
    public T getRemote() {
        return remote;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof ChangedItem)) {
            return false;
        }
        ChangedItem<?> that = (ChangedItem<?>) o;
        return Objects.equals(local, that.local) && Objects.equals(remote, that.remote);
    }

    @Override
    public int hashCode() {
        return Objects.hash(local, remote);
    }

    @Override
    public String toString() {
        return "ChangedItem{local=" + local + ", remote=" + remote + '}';
    }
}
