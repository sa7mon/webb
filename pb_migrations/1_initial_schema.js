/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // messages
  const messages = new Collection({
    name: "messages",
    type: "base",
    fields: [
      { type: "text",   name: "source_id",    required: true },
      { type: "text",   name: "source_index" },
      { type: "text",   name: "message" },
      { type: "number", name: "cap_code" },
      { type: "date",   name: "timestamp" },
      { type: "text",   name: "frequency" },
      { type: "text",   name: "frag" },
      { type: "text",   name: "protocol" },
      { type: "text",   name: "type" },
      { type: "text",   name: "doc_id" },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_messages_source_id ON messages (source_id)",
      "CREATE INDEX idx_messages_cap_code ON messages (cap_code)",
      "CREATE INDEX idx_messages_timestamp ON messages (timestamp)",
    ],
  });
  app.save(messages);

  // clusters
  const clusters = new Collection({
    name: "clusters",
    type: "base",
    fields: [
      { type: "text", name: "name",        required: true },
      { type: "text", name: "description" },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_clusters_name ON clusters (name)",
    ],
  });
  app.save(clusters);

  // filters
  const filters = new Collection({
    name: "filters",
    type: "base",
    fields: [
      {
        type: "relation",
        name: "cluster",
        required: true,
        collectionId: clusters.id,
        maxSelect: 1,
        cascadeDelete: true,
      },
      {
        type: "select",
        name: "type",
        required: true,
        maxSelect: 1,
        values: ["body_wildcard", "cap_code"],
      },
      { type: "text",   name: "pattern" },
      { type: "number", name: "cap_code" },
    ],
  });
  app.save(filters);
}, (app) => {
  for (const name of ["filters", "clusters", "messages"]) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
  }
});
