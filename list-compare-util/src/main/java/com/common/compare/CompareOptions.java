package com.common.compare;

import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Objects;
import java.util.Set;
import java.util.function.BiPredicate;

/**
 * Options for list comparison: ignored fields, id backfill, and custom equality.
 *
 * @param <T> entity type
 */
public final class CompareOptions<T> {

    /**
     * Common database audit / technical columns. Matched case-insensitively
     * and with or without underscores ({@code createTime} equals {@code create_time}).
     */
    public static final Set<String> DEFAULT_IGNORE_FIELDS = Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "id",
            "createBy", "createUser", "createUserId", "createUserName", "creator", "creatorId",
            "createTime", "createdAt", "createdTime", "createDate", "gmtCreate",
            "updateBy", "updateUser", "updateUserId", "updateUserName", "updater", "updaterId", "modifiedBy",
            "updateTime", "updatedAt", "updatedTime", "updateDate", "gmtModified", "modifyTime", "modifiedTime",
            "delFlag", "deleteFlag", "deleted", "isDeleted", "isDelete",
            "version", "revision",
            "tenantId", "tenantCode"
    )));

    private final boolean includeDefaultIgnoreFields;
    private final Set<String> extraIgnoreFields;
    private final boolean fillLocalId;
    private final String idFieldName;
    private final Set<String> retainLocalFields;
    private final BiPredicate<T, T> contentEquals;

    private CompareOptions(Builder<T> builder) {
        this.includeDefaultIgnoreFields = builder.includeDefaultIgnoreFields;
        this.extraIgnoreFields = Collections.unmodifiableSet(new LinkedHashSet<>(builder.extraIgnoreFields));
        this.fillLocalId = builder.fillLocalId;
        this.idFieldName = builder.idFieldName;
        this.retainLocalFields = Collections.unmodifiableSet(new LinkedHashSet<>(builder.retainLocalFields));
        this.contentEquals = builder.contentEquals;
    }

    public static <T> CompareOptions<T> defaults() {
        return CompareOptions.<T>builder().build();
    }

    public static <T> Builder<T> builder() {
        return new Builder<>();
    }

    public boolean isIncludeDefaultIgnoreFields() {
        return includeDefaultIgnoreFields;
    }

    public Set<String> getExtraIgnoreFields() {
        return extraIgnoreFields;
    }

    public boolean isFillLocalId() {
        return fillLocalId;
    }

    public String getIdFieldName() {
        return idFieldName;
    }

    public Set<String> getRetainLocalFields() {
        return retainLocalFields;
    }

    public BiPredicate<T, T> getContentEquals() {
        return contentEquals;
    }

    public static final class Builder<T> {
        private boolean includeDefaultIgnoreFields = true;
        private final Set<String> extraIgnoreFields = new LinkedHashSet<>();
        private boolean fillLocalId = true;
        private String idFieldName = "id";
        private final Set<String> retainLocalFields = new LinkedHashSet<>();
        private BiPredicate<T, T> contentEquals;

        private Builder() {
        }

        /**
         * Whether to ignore the built-in audit/technical fields. Default true.
         */
        public Builder<T> includeDefaultIgnoreFields(boolean includeDefaultIgnoreFields) {
            this.includeDefaultIgnoreFields = includeDefaultIgnoreFields;
            return this;
        }

        public Builder<T> extraIgnoreFields(String... fields) {
            if (fields != null) {
                for (String field : fields) {
                    if (field != null && !field.trim().isEmpty()) {
                        extraIgnoreFields.add(field.trim());
                    }
                }
            }
            return this;
        }

        public Builder<T> extraIgnoreFields(Collection<String> fields) {
            if (fields != null) {
                for (String field : fields) {
                    extraIgnoreFields(field);
                }
            }
            return this;
        }

        /**
         * Copy the local primary key onto the remote update object. Default true
         * so {@code toUpdate} can be persisted directly.
         */
        public Builder<T> fillLocalId(boolean fillLocalId) {
            this.fillLocalId = fillLocalId;
            return this;
        }

        public Builder<T> idFieldName(String idFieldName) {
            if (idFieldName != null && !idFieldName.trim().isEmpty()) {
                this.idFieldName = idFieldName.trim();
            }
            return this;
        }

        /**
         * Extra local fields copied onto remote update objects, e.g. createBy / createTime.
         */
        public Builder<T> retainLocalFields(String... fields) {
            if (fields != null) {
                for (String field : fields) {
                    if (field != null && !field.trim().isEmpty()) {
                        retainLocalFields.add(field.trim());
                    }
                }
            }
            return this;
        }

        /**
         * Custom content equality. When set, reflection-based field compare is skipped.
         */
        public Builder<T> contentEquals(BiPredicate<T, T> contentEquals) {
            this.contentEquals = contentEquals;
            return this;
        }

        public CompareOptions<T> build() {
            Objects.requireNonNull(idFieldName, "idFieldName");
            return new CompareOptions<>(this);
        }
    }
}
