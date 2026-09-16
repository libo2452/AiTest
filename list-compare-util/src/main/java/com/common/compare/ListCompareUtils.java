package com.common.compare;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

/**
 * Compare a pulled (remote) list with a local database list.
 * <p>
 * Records are matched by a unique business key. Content comparison ignores
 * typical table audit fields (creator, create time, updater, delete flag, etc.).
 * The result is three collections: insert, update, and delete.
 */
public final class ListCompareUtils {

    private static final Map<Class<?>, List<Field>> FIELD_CACHE = new ConcurrentHashMap<>();

    private ListCompareUtils() {
    }

    /**
     * Compare with default options (ignore audit fields, fill local id on updates).
     *
     * @param remoteList   pulled / source-of-truth data
     * @param localList    current database rows
     * @param keyExtractor unique key, e.g. {@code Sku::getSkuCode}
     */
    public static <T, K> ListCompareResult<T> compare(Collection<T> remoteList,
                                                      Collection<T> localList,
                                                      Function<T, K> keyExtractor) {
        return compare(remoteList, localList, keyExtractor, CompareOptions.defaults());
    }

    /**
     * Compare and ignore extra business fields in addition to the defaults.
     */
    public static <T, K> ListCompareResult<T> compare(Collection<T> remoteList,
                                                      Collection<T> localList,
                                                      Function<T, K> keyExtractor,
                                                      String... extraIgnoreFields) {
        CompareOptions<T> options = CompareOptions.<T>builder()
                .extraIgnoreFields(extraIgnoreFields)
                .build();
        return compare(remoteList, localList, keyExtractor, options);
    }

    /**
     * Full compare entry with custom options.
     * <p>
     * Null collections are treated as empty. Null elements and null keys are skipped.
     * Duplicate keys in the same list keep the last occurrence.
     */
    public static <T, K> ListCompareResult<T> compare(Collection<T> remoteList,
                                                      Collection<T> localList,
                                                      Function<T, K> keyExtractor,
                                                      CompareOptions<T> options) {
        Objects.requireNonNull(keyExtractor, "keyExtractor");
        CompareOptions<T> resolved = options == null ? CompareOptions.defaults() : options;

        Map<K, T> remoteMap = indexByKey(remoteList, keyExtractor);
        Map<K, T> localMap = indexByKey(localList, keyExtractor);
        Set<String> ignoreNames = buildIgnoreNames(resolved);

        List<T> toInsert = new ArrayList<>();
        List<T> toUpdate = new ArrayList<>();
        List<T> toDelete = new ArrayList<>();
        List<ChangedItem<T>> changedItems = new ArrayList<>();

        for (Map.Entry<K, T> entry : remoteMap.entrySet()) {
            T remote = entry.getValue();
            T local = localMap.remove(entry.getKey());
            if (local == null) {
                toInsert.add(remote);
                continue;
            }
            if (!sameContent(local, remote, resolved, ignoreNames)) {
                applyRetainPolicy(local, remote, resolved);
                toUpdate.add(remote);
                changedItems.add(new ChangedItem<>(local, remote));
            }
        }
        toDelete.addAll(localMap.values());

        return new ListCompareResult<>(toInsert, toUpdate, toDelete, changedItems);
    }

    /**
     * Build a composite unique key from multiple getters.
     *
     * <pre>{@code
     * ListCompareUtils.compare(remote, local,
     *     ListCompareUtils.compositeKey(Order::getShopId, Order::getOuterNo));
     * }</pre>
     */
    @SafeVarargs
    public static <T> Function<T, Object> compositeKey(Function<T, ?>... extractors) {
        if (extractors == null || extractors.length == 0) {
            throw new IllegalArgumentException("compositeKey requires at least one extractor");
        }
        for (Function<T, ?> extractor : extractors) {
            if (extractor == null) {
                throw new IllegalArgumentException("compositeKey extractor must not be null");
            }
        }
        Function<T, ?>[] copy = Arrays.copyOf(extractors, extractors.length);
        return item -> {
            Object[] parts = new Object[copy.length];
            for (int i = 0; i < copy.length; i++) {
                parts[i] = copy[i].apply(item);
            }
            return new CompositeKey(parts);
        };
    }

    private static <T, K> Map<K, T> indexByKey(Collection<T> list, Function<T, K> keyExtractor) {
        Map<K, T> map = new LinkedHashMap<>();
        if (list == null) {
            return map;
        }
        for (T item : list) {
            if (item == null) {
                continue;
            }
            K key = keyExtractor.apply(item);
            if (key == null) {
                continue;
            }
            map.put(key, item);
        }
        return map;
    }

    private static <T> boolean sameContent(T local, T remote, CompareOptions<T> options, Set<String> ignoreNames) {
        if (options.getContentEquals() != null) {
            return options.getContentEquals().test(local, remote);
        }
        return reflectEquals(local, remote, ignoreNames);
    }

    private static boolean reflectEquals(Object local, Object remote, Set<String> ignoreNames) {
        if (local == remote) {
            return true;
        }
        if (local == null || remote == null) {
            return false;
        }
        // Prefer the remote runtime type so pulled DTO fields drive the comparison
        // when both sides share a class hierarchy.
        Class<?> type = remote.getClass();
        if (!type.isAssignableFrom(local.getClass()) && !local.getClass().isAssignableFrom(type)) {
            type = local.getClass();
        }
        List<Field> fields = resolveFields(type);
        for (Field field : fields) {
            if (shouldIgnore(field, ignoreNames)) {
                continue;
            }
            Object left = readField(field, compatibleTarget(field, local));
            Object right = readField(field, compatibleTarget(field, remote));
            if (!fieldValueEquals(left, right)) {
                return false;
            }
        }
        return true;
    }

    private static Object compatibleTarget(Field field, Object target) {
        if (target == null) {
            return null;
        }
        if (field.getDeclaringClass().isAssignableFrom(target.getClass())) {
            return target;
        }
        return null;
    }

    private static boolean shouldIgnore(Field field, Set<String> ignoreNames) {
        if (field.isAnnotationPresent(DiffIgnore.class)) {
            return true;
        }
        return ignoreNames.contains(normalizeName(field.getName()));
    }

    private static Set<String> buildIgnoreNames(CompareOptions<?> options) {
        Set<String> names = new LinkedHashSet<>();
        if (options.isIncludeDefaultIgnoreFields()) {
            for (String field : CompareOptions.DEFAULT_IGNORE_FIELDS) {
                names.add(normalizeName(field));
            }
        }
        for (String field : options.getExtraIgnoreFields()) {
            names.add(normalizeName(field));
        }
        return names;
    }

    static String normalizeName(String name) {
        if (name == null) {
            return "";
        }
        StringBuilder builder = new StringBuilder(name.length());
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c == '_' || c == '-') {
                continue;
            }
            builder.append(Character.toLowerCase(c));
        }
        return builder.toString();
    }

    private static List<Field> resolveFields(Class<?> type) {
        return FIELD_CACHE.computeIfAbsent(type, clazz -> {
            List<Field> fields = new ArrayList<>();
            Class<?> current = clazz;
            while (current != null && current != Object.class) {
                for (Field field : current.getDeclaredFields()) {
                    int modifiers = field.getModifiers();
                    if (Modifier.isStatic(modifiers) || Modifier.isTransient(modifiers) || field.isSynthetic()) {
                        continue;
                    }
                    field.setAccessible(true);
                    fields.add(field);
                }
                current = current.getSuperclass();
            }
            return Collections.unmodifiableList(fields);
        });
    }

    private static Object readField(Field field, Object target) {
        if (target == null) {
            return null;
        }
        try {
            return field.get(target);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("Failed to read field: " + field.getName(), e);
        }
    }

    private static void writeField(Field field, Object target, Object value) {
        if (target == null) {
            return;
        }
        try {
            field.set(target, value);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException("Failed to write field: " + field.getName(), e);
        }
    }

    private static boolean fieldValueEquals(Object left, Object right) {
        if (left == right) {
            return true;
        }
        if (left == null || right == null) {
            return false;
        }
        if (left instanceof BigDecimal && right instanceof BigDecimal) {
            return ((BigDecimal) left).compareTo((BigDecimal) right) == 0;
        }
        if (left.getClass().isArray() || right.getClass().isArray()) {
            return Objects.deepEquals(left, right);
        }
        return Objects.equals(left, right);
    }

    private static <T> void applyRetainPolicy(T local, T remote, CompareOptions<T> options) {
        Set<String> retain = new LinkedHashSet<>();
        if (options.isFillLocalId()) {
            retain.add(normalizeName(options.getIdFieldName()));
        }
        for (String field : options.getRetainLocalFields()) {
            retain.add(normalizeName(field));
        }
        if (retain.isEmpty()) {
            return;
        }
        for (Field field : resolveFields(remote.getClass())) {
            if (!retain.contains(normalizeName(field.getName()))) {
                continue;
            }
            Object localValue = readField(field, compatibleTarget(field, local));
            writeField(field, remote, localValue);
        }
    }

    private static final class CompositeKey {
        private final Object[] parts;

        private CompositeKey(Object[] parts) {
            this.parts = parts;
        }

        @Override
        public boolean equals(Object o) {
            if (this == o) {
                return true;
            }
            if (!(o instanceof CompositeKey)) {
                return false;
            }
            return Arrays.deepEquals(parts, ((CompositeKey) o).parts);
        }

        @Override
        public int hashCode() {
            return Arrays.deepHashCode(parts);
        }

        @Override
        public String toString() {
            return Arrays.deepToString(parts);
        }
    }
}
