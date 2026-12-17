// Segmentos de clientes en la Admin API (requieren read_customers / write_customers).

const SEGMENT_FIELDS = 'id name query creationDate lastEditDate';

export const SEGMENTS_QUERY = /* GraphQL */ `
  query ImportSegments($after: String) {
    segments(first: 250, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { ${SEGMENT_FIELDS} }
    }
  }
`;

export const SEGMENT_CREATE_MUTATION = /* GraphQL */ `
  mutation SegmentCreate($name: String!, $query: String!) {
    segmentCreate(name: $name, query: $query) {
      segment { ${SEGMENT_FIELDS} }
      userErrors { field message }
    }
  }
`;

export const SEGMENT_UPDATE_MUTATION = /* GraphQL */ `
  mutation SegmentUpdate($id: ID!, $name: String, $query: String) {
    segmentUpdate(id: $id, name: $name, query: $query) {
      segment { ${SEGMENT_FIELDS} }
      userErrors { field message }
    }
  }
`;

export const SEGMENT_DELETE_MUTATION = /* GraphQL */ `
  mutation SegmentDelete($id: ID!) {
    segmentDelete(id: $id) {
      deletedSegmentId
      userErrors { field message }
    }
  }
`;

export type ShopifySegment = { id: string; name: string; query: string; creationDate: string; lastEditDate: string };
export type SegmentUserErrors = { field: string[] | null; message: string }[];
