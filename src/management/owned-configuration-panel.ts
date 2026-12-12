import type { CatalogRequest } from './catalog-client.ts';
import type { CatalogElement } from './catalog-view.ts';
import {
  type ConfigurationDisplay,
  type ConfigurationOutcome,
  type ConfigurationPublication,
  type ConfigurationRead,
  type ConfigurationRevisionPage,
  listOwnedConfigurationRevisions,
  publishOwnedConfiguration,
  readOwnedConfiguration,
} from './owned-configuration-client.ts';
import { mountConfigurationRegistration } from './owned-configuration-registration.ts';

type FocusTarget = 'none' | 'status' | 'review-trigger';

type PublishTransition =
  | {
      readonly kind: 'initial' | 'forward';
      readonly triggerLabel: string;
      readonly heading: string;
      readonly confirmLabel: string;
      readonly cancelLabel: string;
    }
  | {
      readonly kind: 'rollback';
      readonly triggerLabel: string;
      readonly heading: string;
      readonly confirmLabel: string;
      readonly cancelLabel: string;
      readonly warning: string;
    }
  | {
      readonly kind: 'noop';
      readonly statusText: string;
    };

function classifyTransition(target: number, expected: ConfigurationPublication): PublishTransition {
  if (expected.revision === null) {
    return {
      kind: 'initial',
      triggerLabel: 'Review initial publication',
      heading: 'Review initial publication',
      confirmLabel: 'Confirm initial publication',
      cancelLabel: 'Cancel publication',
    };
  }
  if (target === expected.revision) {
    return {
      kind: 'noop',
      statusText: `Revision ${target} is currently published.`,
    };
  }
  if (target < expected.revision) {
    return {
      kind: 'rollback',
      triggerLabel: `Review rollback to revision ${target}`,
      heading: `Review rollback to revision ${target}`,
      confirmLabel: `Confirm rollback to revision ${target}`,
      cancelLabel: 'Cancel rollback',
      warning: `Rollback warning: this changes publication from revision ${expected.revision} back to older saved revision ${target}.`,
    };
  }
  return {
    kind: 'forward',
    triggerLabel: `Review publication of revision ${target}`,
    heading: `Review publication of revision ${target}`,
    confirmLabel: `Confirm publication of revision ${target}`,
    cancelLabel: 'Cancel publication',
  };
}

function sortCandidates<T extends { readonly priority: number; readonly id: string }>(
  candidates: readonly T[],
): T[] {
  return [...candidates].sort((a, b) =>
    a.priority < b.priority
      ? -1
      : a.priority > b.priority
        ? 1
        : a.id < b.id
          ? -1
          : a.id > b.id
            ? 1
            : 0,
  );
}

/** Caller supplies fresh server-enforced authority and MUST dispose on identity change/expiry.
 * No token, grant acquisition, provider calls or automatic deployment wiring is supplied here.
 */
export function mountOwnedConfigurationPanel(root: CatalogElement, request: CatalogRequest) {
  let stopped = false;
  let locked: 'denied' | 'unauthenticated' | undefined;
  let epoch = 0;
  let pending: AbortController | undefined;
  let current: ConfigurationPublication | undefined;
  let acknowledged: ConfigurationPublication | undefined;
  let revisionPage: ConfigurationRevisionPage | undefined;
  let selected:
    | { revision: number; data: Pick<ConfigurationRead, 'configuration' | 'provenance'> }
    | undefined;
  let inputDraft = '';
  let validationError: string | undefined;
  let clearInput = () => {};
  let releaseEscape = () => {};
  let registration: ReturnType<typeof mountConfigurationRegistration> | undefined;
  const page = (
    root.ownerDocument as typeof root.ownerDocument & {
      readonly defaultView?: {
        addEventListener(
          type: string,
          listener: (event?: { preventDefault(): void; readonly key?: string }) => void,
        ): void;
        removeEventListener(
          type: string,
          listener: (event?: { preventDefault(): void; readonly key?: string }) => void,
        ): void;
      } | null;
    }
  ).defaultView;
  const element = (tag: string, label?: string, className?: string) => {
    const node = root.ownerDocument.createElement(tag);
    if (label !== undefined) node.textContent = label;
    if (className !== undefined) node.setAttribute('class', className);
    return node;
  };
  function startRegistration(source?: {
    readonly revision: number;
    readonly configuration: ConfigurationDisplay;
  }) {
    revisionPage = undefined;
    current = undefined;
    acknowledged = undefined;
    selected = undefined;
    inputDraft = '';
    clearInput();
    ++epoch;
    registration = mountConfigurationRegistration(
      root,
      request,
      {
        saved(revision, configuration) {
          selected = {
            revision,
            data: {
              configuration,
              provenance: null,
            },
          };
          render(
            `Saved revision: ${revision}. Not published by this save. Refresh or read this saved revision to obtain current publication metadata. Runtime readiness: unknown.`,
            false,
            'status',
          );
        },
        denied: deny,
        cancel() {
          render(
            'Registration closed. Any saved revision remains immutable; refresh publication before publishing.',
            false,
            'status',
          );
        },
      },
      source,
    );
  }
  function active(turn: number) {
    return !stopped && !locked && !pending && epoch === turn;
  }
  function metaPair(term: string, value: string, monospace = false) {
    const pair = element('div', undefined, 'og-cfg-meta-pair');
    pair.append(element('dt', term, 'og-cfg-meta-term'));
    const dd = element('dd', undefined, 'og-cfg-meta-value');
    dd.append(monospace ? element('code', value, 'og-cfg-code') : element('span', value));
    pair.append(dd);
    return pair;
  }
  function renderConfigurationPayload(
    container: CatalogElement,
    configuration: ConfigurationDisplay,
    provenance: ConfigurationRead['provenance'],
  ) {
    const providersHeading = element('h4', 'Registered destinations', 'og-cfg-section-heading');
    const providers = element('ul', undefined, 'og-cfg-list');
    for (const provider of configuration.providers) {
      const item = element('li', undefined, 'og-cfg-item');
      const header = element('div', undefined, 'og-cfg-item-header');
      header.append(
        element('span', `Provider ${provider.id}`, 'og-cfg-code'),
        element(
          'span',
          provider.kind === 'openrouter' ? 'OpenRouter' : `Direct (${provider.kind})`,
          provider.kind === 'openrouter'
            ? 'og-cfg-badge og-cfg-badge-openrouter'
            : 'og-cfg-badge og-cfg-badge-direct',
        ),
      );
      const details = element('dl', undefined, 'og-cfg-meta-list');
      details.append(
        metaPair('Kind', provider.kind),
        metaPair('Origin', provider.origin, true),
        metaPair('Credentials', 'Credential details omitted.'),
      );
      item.append(header, details);
      providers.append(item);
    }
    container.append(providersHeading, providers);
    for (const route of configuration.routes) {
      const routeBlock = element('div', undefined, 'og-cfg-route');
      routeBlock.append(
        element('h4', `Route ${route.id}: ${route.alias}`, 'og-cfg-section-heading'),
        element(
          'p',
          `Strategy: ${route.strategy}. Lower integer priority wins; ties use candidate ID in ascending code-unit order.`,
          'og-cfg-muted',
        ),
      );
      const candidates = element('ol', undefined, 'og-cfg-list');
      for (const candidate of sortCandidates(route.candidates)) {
        const item = element('li', undefined, 'og-cfg-item');
        const header = element('div', undefined, 'og-cfg-item-header');
        const isDirect = candidate.providerSlug === null;
        header.append(
          element('span', `Candidate ${candidate.id}`, 'og-cfg-code'),
          element('span', `Priority ${candidate.priority}`, 'og-cfg-badge og-cfg-badge-saved'),
          element(
            'span',
            isDirect ? 'Direct' : 'OpenRouter',
            isDirect ? 'og-cfg-badge og-cfg-badge-direct' : 'og-cfg-badge og-cfg-badge-openrouter',
          ),
        );
        const details = element('dl', undefined, 'og-cfg-meta-list');
        details.append(
          metaPair('Transport', candidate.transportProviderId, true),
          metaPair('Final provider', candidate.providerId, true),
          metaPair('Upstream model', candidate.upstreamModelId, true),
          metaPair(
            'Routing',
            isDirect
              ? 'routing: direct (no OpenRouter slug)'
              : `OpenRouter provider slug: ${candidate.providerSlug}`,
            !isDirect,
          ),
        );
        item.append(header, details);
        candidates.append(item);
      }
      routeBlock.append(
        candidates,
        element(
          'p',
          `${route.jevEnabled ? 'Jev enabled' : 'Jev disabled'}; research-only. Prompt-sharing consent: ${route.sharePrompt ? 'recorded' : 'not given'}. Consent grants no external-call or production/license authorization and is separate from content auditing. Settings are read-only.`,
          'og-cfg-muted',
        ),
      );
      container.append(routeBlock);
    }
    container.append(
      element(
        'p',
        provenance
          ? `Imported from legacy ${provenance.kind} route ${provenance.routeId}, version ${provenance.version}.`
          : 'No legacy import provenance.',
        'og-cfg-muted',
      ),
    );
  }
  function renderBoundaries() {
    const boundaries = element('aside', undefined, 'og-cfg-boundaries');
    boundaries.setAttribute('aria-label', 'Deployment prerequisites and pending capabilities');
    boundaries.append(
      element('h3', 'Scope and pending prerequisites', 'og-cfg-section-heading'),
      element(
        'p',
        'First registration uses approved registry choices. New revisions are complete replacement configurations; copying an exactly read revision creates a separate draft; import creation remains pending. No credentials can be entered here.',
      ),
      element(
        'p',
        'Load saved revisions to inspect an existing revision, or enter a known revision number. Listing grants no publication or runtime authority.',
      ),
      element(
        'p',
        'Deployment must mount the configuration API, provide this authorized session integration and verify runtime evidence, reservations, audit and activation prerequisites.',
      ),
    );
    return boundaries;
  }
  function render(
    message = 'Read publication or a known saved revision.',
    error = false,
    focusTarget: FocusTarget = 'none',
  ) {
    if (stopped) return;
    registration?.dispose();
    registration = undefined;
    releaseEscape();
    releaseEscape = () => {};
    clearInput();
    const turn = ++epoch;
    const isBusy = !!pending;
    const section = element('section', undefined, 'og-cfg-panel');
    section.setAttribute('aria-label', 'Owned routing configuration');
    section.setAttribute('aria-busy', String(isBusy));
    const header = element('div', undefined, 'og-cfg-header');
    header.append(element('h2', 'Owned routing configuration', 'og-cfg-title'));
    if (!locked) {
      header.append(
        element(
          'p',
          'Runtime readiness: unknown. Publication does not activate routing. No health or budget guarantee is provided.',
          'og-cfg-readiness-strip',
        ),
      );
    }
    const isAlert = error || !!locked;
    const status = element(
      'p',
      locked === 'denied'
        ? 'Access denied. Reauthorize before managing configuration.'
        : locked === 'unauthenticated'
          ? 'Sign in required. Configuration has been cleared.'
          : message,
      isAlert ? 'og-cfg-banner og-cfg-banner-alert' : 'og-cfg-banner og-cfg-banner-status',
    );
    status.setAttribute('role', isAlert ? 'alert' : 'status');
    status.setAttribute('tabindex', '-1');
    section.append(header, status);
    let reviewTrigger: CatalogElement | undefined;
    if (!locked) {
      const makeButton = (
        label: string,
        run: () => void,
        variant: 'secondary' | 'primary' | 'danger' = 'secondary',
      ) => {
        const className =
          variant === 'primary'
            ? 'og-cfg-button og-cfg-button-primary'
            : variant === 'danger'
              ? 'og-cfg-button og-cfg-button-danger'
              : 'og-cfg-button';
        const node = element('button', label, className);
        node.setAttribute('type', 'button');
        if (isBusy) node.setAttribute('disabled', '');
        node.addEventListener('click', () => {
          if (active(turn)) run();
        });
        return node;
      };
      const toolbar = element('div', undefined, 'og-cfg-card og-cfg-toolbar');
      const pubRow = element('div', undefined, 'og-cfg-pub-row');
      if (current) {
        pubRow.append(
          element(
            'p',
            current.revision === null
              ? `No published revision. Publication generation: ${current.generation}.`
              : `Published revision: ${current.revision}. Publication generation: ${current.generation}.`,
            'og-cfg-pub-summary',
          ),
        );
      } else if (acknowledged) {
        pubRow.append(
          element(
            'p',
            `Last acknowledged publication: revision ${acknowledged.revision ?? 'none'}, generation ${acknowledged.generation}. Refresh publication to verify current server state.`,
            'og-cfg-pub-summary',
          ),
        );
      } else {
        pubRow.append(
          element(
            'p',
            isBusy
              ? 'Reading publication status…'
              : 'Publication status not loaded. Refresh publication to inspect current server state.',
            'og-cfg-muted',
          ),
        );
      }
      pubRow.append(
        makeButton('Refresh publication', () => {
          validationError = undefined;
          void load(null, false);
        }),
      );
      toolbar.append(pubRow);
      const revisions = element('div', undefined, 'og-cfg-card');
      revisions.append(element('h3', 'Saved revisions', 'og-cfg-subheading'));
      revisions.append(
        makeButton(revisionPage ? 'Refresh saved revisions' : 'Load saved revisions', () => {
          void loadRevisions(null);
        }),
      );
      if (revisionPage) {
        if (!revisionPage.revisions.length)
          revisions.append(element('p', 'No saved revisions.', 'og-cfg-muted'));
        const items = element('ul', undefined, 'og-cfg-list');
        for (const item of revisionPage.revisions) {
          const row = element('li', undefined, 'og-cfg-item');
          const created = new Date(item.createdAtMs);
          row.append(
            makeButton(`Inspect revision ${item.revision}`, () => {
              void load(item.revision, false);
            }),
            element(
              'p',
              Number.isFinite(created.getTime())
                ? `Created: ${created.toISOString()}`
                : 'Creation time unavailable.',
              'og-cfg-muted',
            ),
          );
          items.append(row);
        }
        revisions.append(
          items,
          element(
            'p',
            'Newest revisions appear on refresh. Older pages are not a historical snapshot.',
            'og-cfg-muted',
          ),
        );
        const cursor = revisionPage.nextCursor;
        if (cursor !== null)
          revisions.append(
            makeButton('Older revisions', () => {
              void loadRevisions(cursor);
            }),
          );
      }
      toolbar.append(revisions);
      toolbar.append(
        makeButton('Create new revision', () => {
          startRegistration();
        }),
      );

      const lookup = element('div', undefined, 'og-cfg-lookup');
      const label = element('label', undefined, 'og-cfg-field');
      label.append(element('span', 'Saved revision number', 'og-cfg-field-label'));
      const input = element('input', undefined, 'og-cfg-input');
      input.setAttribute('type', 'text');
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('maxlength', '16');
      input.value = inputDraft;
      if (isBusy) input.setAttribute('disabled', '');
      if (validationError) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', 'og-cfg-revision-error');
      }
      const submitRead = () => {
        const value = input.value ?? '';
        const number = Number(value);
        if (!/^[1-9][0-9]*$/u.test(value) || !Number.isSafeInteger(number)) {
          validationError = 'Enter a positive safe integer revision.';
          inputDraft = /^[0-9.eE+\-\s]{1,16}$/u.test(value) ? value : '';
          render(validationError, true, 'status');
          return;
        }
        validationError = undefined;
        inputDraft = '';
        void load(number, false);
      };
      input.addEventListener('keydown', (event) => {
        if (event?.key === 'Enter') {
          event.preventDefault();
          if (active(turn)) submitRead();
        }
      });
      label.append(input);
      clearInput = () => {
        input.value = '';
      };
      lookup.append(label, makeButton('Read saved revision', submitRead));
      toolbar.append(lookup);
      if (validationError) {
        const fieldError = element('p', validationError, 'og-cfg-field-error');
        fieldError.setAttribute('id', 'og-cfg-revision-error');
        toolbar.append(fieldError);
      }
      section.append(toolbar);

      if (selected) {
        const revisionCard = element('div', undefined, 'og-cfg-card og-cfg-revision-card');
        const revisionHeader = element('div', undefined, 'og-cfg-revision-header');
        const revisionMeta = element('div', undefined, 'og-cfg-revision-meta');
        revisionMeta.append(
          element('h3', `Saved revision: ${selected.revision}`, 'og-cfg-subheading'),
        );
        const isCurrentlyPublished = current?.revision === selected.revision;
        revisionMeta.append(
          element(
            'span',
            isCurrentlyPublished
              ? 'This saved revision is currently published.'
              : 'This saved revision is not confirmed as currently published.',
            isCurrentlyPublished
              ? 'og-cfg-badge og-cfg-badge-published'
              : 'og-cfg-badge og-cfg-badge-saved',
          ),
        );
        revisionHeader.append(revisionMeta);
        if (current && selected.data.configuration) {
          const source = {
            revision: selected.revision,
            configuration: selected.data.configuration,
          };
          revisionHeader.append(
            makeButton(`Copy revision ${source.revision} to draft`, () =>
              startRegistration(source),
            ),
          );
        }
        if (current) {
          const transition = classifyTransition(selected.revision, current);
          if (transition.kind === 'noop') {
            revisionHeader.append(element('p', transition.statusText, 'og-cfg-noop-note'));
          } else {
            reviewTrigger = makeButton(
              transition.triggerLabel,
              review,
              transition.kind === 'rollback' ? 'danger' : 'primary',
            );
            revisionHeader.append(reviewTrigger);
          }
        }
        revisionCard.append(revisionHeader);
        if (selected.data.configuration) {
          renderConfigurationPayload(
            revisionCard,
            selected.data.configuration,
            selected.data.provenance,
          );
        } else {
          const source = selected.data.provenance;
          revisionCard.append(
            element(
              'p',
              source
                ? `Imported from legacy ${source.kind} route ${source.routeId}, version ${source.version}.`
                : 'No legacy import provenance.',
              'og-cfg-muted',
            ),
          );
        }
        section.append(revisionCard);
      }
      section.append(renderBoundaries());
    }
    root.replaceChildren(section);
    if (!isBusy) {
      if (focusTarget === 'review-trigger' && reviewTrigger) {
        reviewTrigger.focus();
      } else if (focusTarget === 'status' || isAlert) {
        status.focus();
      }
    }
  }
  function deny(state: 'denied' | 'unauthenticated') {
    locked = state;
    current = undefined;
    acknowledged = undefined;
    selected = undefined;
    revisionPage = undefined;
    inputDraft = '';
    validationError = undefined;
    render('', true, 'status');
  }
  function failure(
    state: Exclude<ConfigurationOutcome<unknown>['state'], 'ready'>,
    mutation: boolean,
  ) {
    if (state === 'denied' || state === 'unauthenticated') {
      deny(state);
      return;
    }
    const message =
      state === 'conflict'
        ? 'Publication conflict. Another administrator may have changed publication.'
        : state === 'invalid'
          ? 'Validation failed. Configuration or current registry approval may no longer be valid.'
          : state === 'missing'
            ? 'Saved revision not found.'
            : 'Configuration unavailable. API, database or required audit could not confirm the operation.';
    render(
      mutation
        ? `${message} Publication outcome is not confirmed. Refresh publication before another attempt; do not blindly retry.`
        : message,
      true,
      'status',
    );
  }
  async function load(revision: number | null, initial: boolean) {
    if (stopped || locked || pending) return;
    const controller = new AbortController();
    pending = controller;
    if (revision === null) {
      selected = undefined;
      acknowledged = undefined;
    }
    render('Loading configuration…', false, 'none');
    const result = await readOwnedConfiguration(request, revision, controller.signal);
    if (stopped || pending !== controller) return;
    pending = undefined;
    if (result.state !== 'ready') {
      if (revision === null) {
        current = undefined;
        selected = undefined;
        acknowledged = undefined;
      } else if (result.state === 'missing' || result.state === 'invalid') {
        selected = undefined;
      } else {
        selected = undefined;
        current = undefined;
      }
      failure(result.state, false);
      return;
    }
    acknowledged = undefined;
    current = result.data.publication;
    if (revision !== null) selected = { revision, data: result.data };
    else selected = undefined;
    render('Read publication or a known saved revision.', false, initial ? 'none' : 'status');
  }
  async function loadRevisions(cursor: string | null) {
    if (stopped || locked || pending) return;
    const controller = new AbortController();
    pending = controller;
    revisionPage = undefined;
    // A list read cannot supply or refresh publication authority.
    current = undefined;
    selected = undefined;
    acknowledged = undefined;
    render('Loading saved revisions…', false, 'none');
    const result = await listOwnedConfigurationRevisions(request, cursor, controller.signal);
    if (stopped || pending !== controller) return;
    pending = undefined;
    if (result.state !== 'ready') {
      if (result.state === 'invalid' || result.state === 'missing' || result.state === 'conflict') {
        render(
          'Saved revision page is stale or invalid. Load saved revisions again.',
          true,
          'status',
        );
        return;
      }
      failure(result.state, false);
      return;
    }
    revisionPage = result.data;
    render(
      result.data.revisions.length
        ? 'Saved revisions loaded. Select a revision to read current publication metadata.'
        : 'No saved revisions.',
      false,
      'status',
    );
  }
  function review() {
    if (stopped || locked || pending || !selected || !current) return;
    const transition = classifyTransition(selected.revision, current);
    if (transition.kind === 'noop') return;
    releaseEscape();
    releaseEscape = () => {};
    inputDraft = '';
    validationError = undefined;
    clearInput();
    registration?.dispose();
    registration = undefined;
    const target = selected.revision;
    const inspected = selected.data;
    const expected = current;
    const turn = ++epoch;
    const section = element('section', undefined, 'og-cfg-panel');
    section.setAttribute('aria-label', 'Confirm configuration publication');
    const card = element('div', undefined, 'og-cfg-card');
    const title = element('h2', transition.heading, 'og-cfg-title');
    title.setAttribute('tabindex', '-1');
    card.append(title);
    if (transition.kind === 'rollback') {
      const warning = element('p', transition.warning, 'og-cfg-banner og-cfg-banner-warning');
      warning.setAttribute('role', 'alert');
      card.append(warning);
    }
    card.append(
      element(
        'p',
        `Target saved revision: ${target}. Expected published revision: ${expected.revision ?? 'none'}; generation: ${expected.generation}. The server revalidates current permission and approved destinations. This action does not activate inference. Runtime readiness: unknown.`,
      ),
    );
    if (inspected.configuration) {
      const summaryHeading = element(
        'h3',
        `Target revision summary (revision ${target})`,
        'og-cfg-subheading',
      );
      const summaryStats = element(
        'p',
        `Providers: ${inspected.configuration.providers.length}; routes: ${inspected.configuration.routes.length}; total candidates: ${inspected.configuration.routes.reduce((sum, route) => sum + route.candidates.length, 0)}. Credential details omitted.`,
        'og-cfg-muted',
      );
      card.append(summaryHeading, summaryStats);
      renderConfigurationPayload(card, inspected.configuration, inspected.provenance);
    }
    const cancelReview = () => {
      if (!active(turn)) return;
      releaseEscape();
      releaseEscape = () => {};
      render('Publication cancelled locally. No request sent.', false, 'review-trigger');
    };
    const onKeydown = (event?: { preventDefault(): void; readonly key?: string }) => {
      if (event?.key === 'Escape') {
        event.preventDefault();
        cancelReview();
      }
    };
    section.addEventListener('keydown', onKeydown);
    page?.addEventListener('keydown', onKeydown);
    releaseEscape = () => {
      page?.removeEventListener('keydown', onKeydown);
    };
    const actions = element('div', undefined, 'og-cfg-confirm-actions');
    const cancel = element('button', transition.cancelLabel, 'og-cfg-button');
    cancel.setAttribute('type', 'button');
    cancel.addEventListener('click', cancelReview);
    const confirm = element(
      'button',
      transition.confirmLabel,
      transition.kind === 'rollback'
        ? 'og-cfg-button og-cfg-button-danger'
        : 'og-cfg-button og-cfg-button-primary',
    );
    confirm.setAttribute('type', 'button');
    confirm.addEventListener('click', () => {
      if (!active(turn)) return;
      releaseEscape();
      releaseEscape = () => {};
      const controller = new AbortController();
      pending = controller;
      current = undefined;
      acknowledged = undefined;
      selected = undefined;
      render('Publishing configuration… Do not resubmit.', false, 'none');
      void publishOwnedConfiguration(request, target, expected, controller.signal).then(
        (result) => {
          if (stopped || pending !== controller) return;
          pending = undefined;
          if (result.state !== 'ready') {
            failure(result.state, true);
            return;
          }
          acknowledged = result.data;
          render(
            `Publication acknowledged for revision ${result.data.revision}, generation ${result.data.generation}. Refresh publication to verify its current state. Runtime readiness remains unknown.`,
            false,
            'status',
          );
        },
      );
    });
    actions.append(cancel, confirm);
    card.append(actions);
    section.append(card);
    root.replaceChildren(section);
    title.focus();
  }
  function dispose() {
    if (stopped) return;
    stopped = true;
    ++epoch;
    releaseEscape();
    releaseEscape = () => {};
    inputDraft = '';
    validationError = undefined;
    clearInput();
    registration?.dispose();
    registration = undefined;
    pending?.abort();
    pending = undefined;
    current = undefined;
    acknowledged = undefined;
    selected = undefined;
    revisionPage = undefined;
    page?.removeEventListener('pagehide', dispose);
    root.replaceChildren();
  }
  page?.addEventListener('pagehide', dispose);
  void load(null, true);
  return Object.freeze({ dispose });
}
