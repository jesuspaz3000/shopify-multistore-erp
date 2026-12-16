import { type ShopifyCollectionSource, SOURCES_FIELDS } from './collection-source.mapper.js';

// Operaciones del Admin API (2026-10) sobre colecciones. `sources` reemplaza a `ruleSet` (obsoleto desde 2026-07).

type PageInfo = { hasNextPage: boolean; endCursor: string | null };
export type ProductIdPage = { pageInfo: PageInfo; nodes: { id: string }[] };
export type UserErrors = { field: string[] | null; message: string }[];

/** Colecciones de la tienda (todas o las que cambiaron); el detalle de cada una se lee aparte. */
export const COLLECTION_IDS_QUERY = /* GraphQL */ `
  query ImportCollections($after: String, $query: String) {
    collections(first: 250, after: $after, query: $query) {
      pageInfo { hasNextPage endCursor }
      nodes { id updatedAt }
    }
  }
`;

/** Una colección completa: datos, fuentes (condiciones y elegidos) y la primera página de sus productos. */
export const COLLECTION_QUERY = /* GraphQL */ `
  query ImportCollection($id: ID!) {
    collection(id: $id) {
      id
      title
      handle
      descriptionHtml
      sortOrder
      templateSuffix
      updatedAt
      seo { title description }
      image { url altText }
      ${SOURCES_FIELDS}
      products(first: 250) { pageInfo { hasNextPage endCursor } nodes { id } }
    }
  }
`;

export type ShopifyCollection = {
  id: string;
  title: string;
  handle: string;
  descriptionHtml: string;
  sortOrder: string;
  templateSuffix: string | null;
  updatedAt: string;
  seo: { title: string | null; description: string | null };
  image: { url: string; altText: string | null } | null;
  sources: ShopifyCollectionSource[];
  products: ProductIdPage;
};

/** Resto de productos de una colección. */
export const COLLECTION_PRODUCTS_QUERY = /* GraphQL */ `
  query ImportCollectionProducts($id: ID!, $after: String) {
    collection(id: $id) {
      products(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { id } }
    }
  }
`;

/** Resto de productos elegidos a mano de una fuente. */
export const SOURCE_SELECTIONS_QUERY = /* GraphQL */ `
  query ErpCollectionSelections($id: ID!, $after: String) {
    node(id: $id) {
      ... on CollectionConditionsSource {
        inclusion { selections(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { product { id } } } }
      }
    }
  }
`;

const SAVED = /* GraphQL */ `collection { id updatedAt image { url } } userErrors { field message }`;

export const COLLECTION_CREATE_MUTATION = /* GraphQL */ `
  mutation ErpCollectionCreate($collection: CollectionCreateInput!) {
    collectionCreate(collection: $collection) { ${SAVED} }
  }
`;

export const COLLECTION_UPDATE_MUTATION = /* GraphQL */ `
  mutation ErpCollectionUpdate($collection: CollectionUpdateInput!) {
    collectionUpdate(collection: $collection) { ${SAVED} }
  }
`;

export const COLLECTION_DELETE_MUTATION = /* GraphQL */ `
  mutation ErpCollectionDelete($input: CollectionDeleteInput!) {
    collectionDelete(input: $input) { deletedCollectionId userErrors { field message } }
  }
`;

/** Canales de venta de la tienda: una colección recién creada no está publicada en ninguno. */
export const PUBLICATIONS_QUERY = /* GraphQL */ `
  query ErpPublications {
    publications(first: 50) { nodes { id } }
  }
`;

export const PUBLISH_MUTATION = /* GraphQL */ `
  mutation ErpCollectionPublish($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) { userErrors { field message } }
  }
`;

export const STAGED_UPLOAD_MUTATION = /* GraphQL */ `
  mutation ErpCollectionImageUpload($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } }
      userErrors { field message }
    }
  }
`;

export type SavedCollection = { collection: { id: string; updatedAt: string; image: { url: string } | null } | null; userErrors: UserErrors };
export type StagedUploadPayload = {
  stagedUploadsCreate: { stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[] | null; userErrors: UserErrors };
};
