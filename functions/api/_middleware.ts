import { noindex } from '../../src/api/http';

// public/_headers does not reach Functions responses, so the API keeps itself out of search results here.
export const onRequest: PagesFunction = async ({ next }) => noindex(await next());
