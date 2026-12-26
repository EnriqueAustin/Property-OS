import { INestApplication, RequestMethod, Type } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ModulesContainer } from '@nestjs/core';
import { defaultMetadataStorage } from 'class-transformer/cjs/storage';
import { getMetadataStorage } from 'class-validator';
import { IS_PUBLIC_KEY } from '../../src/common/decorators/public.decorator';
import { PERMISSIONS_KEY } from '../../src/common/decorators/require-permission.decorator';

export interface RouteInfo {
  /** `METHOD /api/path/:param`, the key used by every case and allow-list. */
  key: string;
  method: string;
  path: string;
  params: string[];
  isPublic: boolean;
  guards: string[];
  permissions: string[];
  /** Body/query fields that carry a record id, found from the DTO validators. */
  idFields: string[];
  /** Body fields read without a DTO, so nothing can be derived about them. */
  untypedBody: string[];
}

const BUILT_INS: unknown[] = [String, Number, Boolean, Object, Array];

function uuidFields(dto: Type, prefix = ''): string[] {
  const found = new Set<string>();
  const rules = getMetadataStorage().getTargetValidationMetadatas(
    dto,
    '',
    false,
    false,
  );
  for (const rule of rules) {
    const field = `${prefix}${rule.propertyName}`;
    if (rule.name === 'isUuid' || /(_id|Id)s?$/.test(rule.propertyName))
      found.add(field);
    if (rule.type === 'nestedValidation') {
      const nested = defaultMetadataStorage
        .findTypeMetadata(dto, rule.propertyName)
        ?.typeFunction() as Type | undefined;
      if (nested) uuidFields(nested, `${field}.`).forEach((f) => found.add(f));
    }
  }
  return [...found];
}

const asArray = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value : [value ?? ''];

const join = (...parts: string[]) =>
  '/' +
  parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');

function describeHandler(controller: Type, name: string) {
  const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, name) ??
    {}) as Record<string, { index: number; data?: unknown }>;
  const types = (Reflect.getMetadata(
    'design:paramtypes',
    controller.prototype,
    name,
  ) ?? []) as Type[];
  const idFields: string[] = [];
  const untypedBody: string[] = [];
  for (const [key, arg] of Object.entries(args)) {
    const kind: RouteParamtypes = Number(key.split(':')[0]);
    const isBody = kind === RouteParamtypes.BODY;
    if (!isBody && kind !== RouteParamtypes.QUERY) continue;
    const type = types[arg.index];
    if (type && !BUILT_INS.includes(type)) idFields.push(...uuidFields(type));
    else if (isBody)
      untypedBody.push(typeof arg.data === 'string' ? arg.data : '*');
    else if (typeof arg.data === 'string' && /id$/i.test(arg.data))
      idFields.push(arg.data);
  }
  return { idFields, untypedBody };
}

/** Every handler registered with Nest, read from the live application. */
export function listRoutes(app: INestApplication): RouteInfo[] {
  const routes = new Map<string, RouteInfo>();
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      const controller = metatype as Type;
      const proto = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as
          | RequestMethod
          | undefined;
        if (verb === undefined) continue;
        const meta = <T>(key: string) =>
          (Reflect.getMetadata(key, handler) ??
            Reflect.getMetadata(key, controller)) as T;
        const guards = [controller, handler].flatMap(
          (t) => (Reflect.getMetadata(GUARDS_METADATA, t) ?? []) as Type[],
        );
        for (const base of asArray(
          Reflect.getMetadata(PATH_METADATA, controller),
        )) {
          for (const sub of asArray(
            Reflect.getMetadata(PATH_METADATA, handler),
          )) {
            const local = join(base, sub);
            const path = local === '/health' ? local : join('api', local);
            const method = RequestMethod[verb];
            routes.set(`${method} ${path}`, {
              key: `${method} ${path}`,
              method,
              path,
              params: [...path.matchAll(/:(\w+)/g)].map((m) => m[1]),
              isPublic: meta<boolean>(IS_PUBLIC_KEY) === true,
              guards: guards.map((g) => g.name),
              permissions: meta<string[]>(PERMISSIONS_KEY) ?? [],
              ...describeHandler(controller, name),
            });
          }
        }
      }
    }
  }
  return [...routes.values()].sort((a, b) => a.key.localeCompare(b.key));
}

interface ExpressLayer {
  route?: { path: string; methods: Record<string, boolean> };
}

/** What Express will actually answer, to prove the metadata walk missed nothing. */
export function listExpressRoutes(app: INestApplication): string[] {
  const express = app.getHttpAdapter().getInstance() as {
    router: { stack: ExpressLayer[] };
  };
  return express.router.stack
    .flatMap(({ route }) => {
      const methods = route ? Object.keys(route.methods) : [];
      // Middleware mounts are registered for every verb at once; handlers have one.
      return methods.length === 1
        ? [`${methods[0].toUpperCase()} ${route!.path}`]
        : [];
    })
    .sort((a, b) => a.localeCompare(b));
}
