// oxlint-disable-next-line no-control-regex -- not in the registry
export const A = /[\u0000]/;
// oxlint-disable-next-line no-control-regex -- approved in the fixture registry
export const B = /[\u0001]/;
// eslint-disable-next-line no-control-regex
export const C = /[\u0002]/;
// @ts-expect-error not allowed in production
export const D: number = "x";
