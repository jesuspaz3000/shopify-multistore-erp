// Consultas del Admin API (2026-10) para importar. Cada una por debajo del costo máximo (1000 puntos).

export const LOCATIONS_QUERY = /* GraphQL */ `
  query ImportLocations($after: String) {
    # includeLegacy: también las ubicaciones de apps de logística (servicios de fulfillment), como las muestra Shopify.
    locations(first: 50, after: $after, includeLegacy: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        legacyResourceId
        name
        isActive
        fulfillsOnlineOrders
        hasActiveInventory
        isFulfillmentService
        fulfillmentService { handle }
        address { address1 address2 city province provinceCode countryCode zip phone }
      }
    }
  }
`;

/** Stock disponible de todos los ítems de una ubicación (paginado). */
export const LOCATION_LEVELS_QUERY = /* GraphQL */ `
  query ImportLevels($id: ID!, $after: String, $query: String) {
    location(id: $id) {
      inventoryLevels(first: 250, after: $after, query: $query) {
        pageInfo { hasNextPage endCursor }
        nodes {
          item { id }
          quantities(names: ["available"]) { name quantity }
        }
      }
    }
  }
`;

/** Filtro de búsqueda de Shopify: modificados después de `since` (sincronización periódica). */
export const updatedSince = (since: Date) => `updated_at:>'${since.toISOString()}'`;

/** Lista liviana: decide qué productos cambiaron desde la última importación. */
export const PRODUCT_IDS_QUERY = /* GraphQL */ `
  query ImportProductIds($after: String, $query: String) {
    products(first: 100, after: $after, sortKey: ID, query: $query) {
      pageInfo { hasNextPage endCursor }
      nodes { id title updatedAt category { id } }
    }
  }
`;

/** Un producto completo; las variantes se paginan (hasta 2048 por producto). */
export const PRODUCT_QUERY = /* GraphQL */ `
  query ImportProduct($id: ID!, $after: String) {
    product(id: $id) {
      id
      handle
      title
      descriptionHtml
      vendor
      productType
      category { id }
      status
      tags
      updatedAt
      seo { title description }
      options { name position optionValues { name hasVariants } }
      media(first: 50) {
        nodes {
          id
          alt
          mediaContentType
          ... on MediaImage { image { url width height } }
        }
      }
      variants(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          title
          sku
          price
          compareAtPrice
          inventoryPolicy
          taxable
          position
          barcodes(first: 1) { nodes { value } }
          selectedOptions { name value }
          inventoryItem {
            id
            tracked
            requiresShipping
            unitCost { amount }
            countryCodeOfOrigin
            harmonizedSystemCode
            measurement { weight { value unit } }
          }
        }
      }
    }
  }
`;

export type PageInfo = { hasNextPage: boolean; endCursor: string | null };

export type ShopifyLocationNode = {
  id: string;
  legacyResourceId: string;
  name: string;
  isActive: boolean;
  fulfillsOnlineOrders: boolean;
  hasActiveInventory: boolean;
  /** Ubicación de una app de logística (ej. "Snow City Warehouse"): su stock lo maneja la app. */
  isFulfillmentService: boolean;
  fulfillmentService: { handle: string } | null;
  address: {
    address1: string | null;
    address2: string | null;
    city: string | null;
    province: string | null;
    provinceCode: string | null;
    countryCode: string | null;
    zip: string | null;
    phone: string | null;
  };
};

/** Colecciones de la tienda (manuales y automáticas: ruleSet != null). */
export const COLLECTIONS_QUERY = /* GraphQL */ `
  query ImportCollections($after: String, $query: String) {
    collections(first: 100, after: $after, query: $query) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        title
        handle
        descriptionHtml
        ruleSet { appliedDisjunctively rules { column relation condition } }
      }
    }
  }
`;

/** Productos de una colección (paginado). */
export const COLLECTION_PRODUCTS_QUERY = /* GraphQL */ `
  query ImportCollectionProducts($id: ID!, $after: String) {
    collection(id: $id) {
      products(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id }
      }
    }
  }
`;

export type ShopifyCollectionNode = {
  id: string;
  title: string;
  handle: string;
  descriptionHtml: string;
  ruleSet: { appliedDisjunctively: boolean; rules: { column: string; relation: string; condition: string }[] } | null;
};

/** De un producto: sus colecciones y el stock de cada variante por ubicación ("Traer de Shopify"). */
export const PRODUCT_EXTRAS_QUERY = /* GraphQL */ `
  query ImportProductExtras($id: ID!, $after: String) {
    product(id: $id) {
      collections(first: 250) { nodes { id } }
      variants(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          inventoryItem {
            id
            inventoryLevels(first: 50) {
              nodes { location { id } quantities(names: ["available"]) { name quantity } }
            }
          }
        }
      }
    }
  }
`;

export type ProductExtrasPayload = {
  product: {
    collections: { nodes: { id: string }[] };
    variants: {
      pageInfo: PageInfo;
      nodes: { inventoryItem: { id: string; inventoryLevels: { nodes: { location: { id: string }; quantities: { name: string; quantity: number }[] }[] } } }[];
    };
  } | null;
};
