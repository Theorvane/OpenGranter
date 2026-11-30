import type { CatalogRequest } from './catalog-client.ts';
import type { CatalogElement } from './catalog-view.ts';
import {
  type ConfigurationOutcome,
  type ConfigurationPublication,
  type ConfigurationRead,
  publishOwnedConfiguration,
  readOwnedConfiguration,
} from './owned-configuration-client.ts';

/** Caller supplies fresh server-enforced authority and MUST dispose on identity change/expiry.
 * No token, grant acquisition, provider calls or automatic deployment wiring is supplied here.
 */
export function mountOwnedConfigurationPanel(root: CatalogElement, request: CatalogRequest) {
  let stopped = false;
  let locked: 'denied' | 'unauthenticated' | undefined;
  let epoch = 0;
  let pending: AbortController | undefined;
  let current: ConfigurationPublication | undefined;
  let selected: { revision: number; data: ConfigurationRead } | undefined;
  let clearInput = () => {};
  const page = (
    root.ownerDocument as typeof root.ownerDocument & {
      readonly defaultView?: {
        addEventListener(type: string, listener: () => void): void;
        removeEventListener(type: string, listener: () => void): void;
      } | null;
    }
  ).defaultView;
  const element = (tag: string, label?: string) => {
    const node = root.ownerDocument.createElement(tag);
    if (label !== undefined) node.textContent = label;
    return node;
  };
  function active(turn: number) {
    return !stopped && !locked && !pending && epoch === turn;
  }
  function render(message = 'Read publication or a known saved revision.', error = false) {
    if (stopped) return;
    clearInput();
    const turn = ++epoch;
    const section = element('section');
    section.setAttribute('aria-label', 'Owned routing configuration');
    section.setAttribute('aria-busy', String(!!pending));
    const heading = element('h2', 'Owned routing configuration');
    const status = element(
      'p',
      locked === 'denied'
        ? 'Access denied. Reauthorize before managing configuration.'
        : locked === 'unauthenticated'
          ? 'Sign in required. Configuration has been cleared.'
          : message,
    );
    status.setAttribute('role', error || locked ? 'alert' : 'status');
    status.setAttribute('tabindex', '-1');
    section.append(heading, status);
    if (!locked) {
      section.append(
        element(
          'p',
          'First registration pending: approved provider, secret-reference and model-mapping discovery is unavailable. Configuration editing and import creation are pending; no credentials can be entered here.',
        ),
        element(
          'p',
          'Revision listing is unavailable. Enter a saved revision number obtained from your approved administration workflow.',
        ),
        element(
          'p',
          'Runtime readiness: unknown. Publication does not activate routing. Deployment must mount the configuration API, provide this authorized session integration and verify runtime evidence, reservations, audit and activation prerequisites. No health or budget guarantee is provided.',
        ),
      );
      if (current)
        section.append(
          element(
            'p',
            current.revision === null
              ? `No published revision. Publication generation: ${current.generation}.`
              : `Published revision: ${current.revision}. Publication generation: ${current.generation}.`,
          ),
        );
      if (selected) {
        section.append(element('h3', `Saved revision: ${selected.revision}`));
        section.append(
          element(
            'p',
            current?.revision === selected.revision
              ? 'This saved revision is currently published.'
              : 'This saved revision is not confirmed as currently published.',
          ),
        );
        const configuration = selected.data.configuration;
        if (configuration) {
          const providers = element('ul');
          for (const provider of configuration.providers)
            providers.append(
              element(
                'li',
                `Provider ${provider.id} (${provider.kind}): ${provider.origin}. Credential details omitted.`,
              ),
            );
          section.append(element('h3', 'Registered destinations'), providers);
          for (const route of configuration.routes) {
            section.append(
              element('h3', `Route ${route.id}: ${route.alias}`),
              element(
                'p',
                `Strategy: ${route.strategy}. Lower integer priority wins; ties use candidate ID in ascending code-unit order.`,
              ),
            );
            const candidates = element('ol');
            for (const candidate of [...route.candidates].sort((a, b) =>
              a.priority < b.priority
                ? -1
                : a.priority > b.priority
                  ? 1
                  : a.id < b.id
                    ? -1
                    : a.id > b.id
                      ? 1
                      : 0,
            ))
              candidates.append(
                element(
                  'li',
                  `Candidate ${candidate.id}: priority ${candidate.priority}; transport ${candidate.transportProviderId}; final provider ${candidate.providerId}; model ${candidate.upstreamModelId}; provider slug ${candidate.providerSlug ?? 'direct'}.`,
                ),
              );
            section.append(
              candidates,
              element(
                'p',
                `Jev disabled; research-only. Prompt-sharing consent: ${route.sharePrompt ? 'recorded' : 'not given'}. Consent grants no external-call or production/license authorization and is separate from content auditing. Settings are read-only.`,
              ),
            );
          }
        }
        const source = selected.data.provenance;
        section.append(
          element(
            'p',
            source
              ? `Imported from legacy ${source.kind} route ${source.routeId}, version ${source.version}.`
              : 'No legacy import provenance.',
          ),
        );
      }
      if (!pending) {
        const button = (label: string, run: () => void) => {
          const node = element('button', label);
          node.setAttribute('type', 'button');
          node.addEventListener('click', () => {
            if (active(turn)) run();
          });
          return node;
        };
        section.append(
          button('Refresh publication', () => {
            void load(null);
          }),
        );
        const label = element('label', 'Saved revision number');
        const input = element('input');
        input.setAttribute('type', 'text');
        input.setAttribute('inputmode', 'numeric');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('maxlength', '16');
        label.append(input);
        clearInput = () => {
          input.value = '';
        };
        section.append(
          label,
          button('Read saved revision', () => {
            const value = input.value ?? '';
            const number = Number(value);
            if (!/^[1-9][0-9]*$/u.test(value) || !Number.isSafeInteger(number)) {
              render('Enter a positive safe integer revision.', true);
              return;
            }
            void load(number);
          }),
        );
        if (selected && current) section.append(button('Review publication or rollback', review));
      }
    }
    root.replaceChildren(section);
    if (!pending) status.focus();
  }
  function deny(state: 'denied' | 'unauthenticated') {
    locked = state;
    current = undefined;
    selected = undefined;
    render('', true);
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
    );
  }
  async function load(revision: number | null) {
    if (stopped || locked || pending) return;
    const controller = new AbortController();
    pending = controller;
    current = undefined;
    selected = undefined;
    render('Loading configuration…');
    const result = await readOwnedConfiguration(request, revision, controller.signal);
    if (stopped || pending !== controller) return;
    pending = undefined;
    if (result.state !== 'ready') {
      failure(result.state, false);
      return;
    }
    current = result.data.publication;
    if (revision !== null) selected = { revision, data: result.data };
    render();
  }
  function review() {
    if (stopped || locked || pending || !selected || !current) return;
    clearInput();
    const target = selected.revision;
    const expected = current;
    const turn = ++epoch;
    const section = element('section');
    section.setAttribute('aria-label', 'Confirm configuration publication');
    const title = element('h2', 'Review publication or rollback');
    title.setAttribute('tabindex', '-1');
    section.append(
      title,
      element(
        'p',
        `Target saved revision: ${target}. Expected published revision: ${expected.revision ?? 'none'}; generation: ${expected.generation}. Selecting an older saved revision is rollback. The server revalidates current permission and approved destinations. This action does not activate inference.`,
      ),
    );
    const cancel = element('button', 'Cancel publication');
    cancel.setAttribute('type', 'button');
    cancel.addEventListener('click', () => {
      if (active(turn)) render('Publication cancelled locally. No request sent.');
    });
    const confirm = element('button', 'Confirm publication');
    confirm.setAttribute('type', 'button');
    confirm.addEventListener('click', () => {
      if (!active(turn)) return;
      const controller = new AbortController();
      pending = controller;
      current = undefined;
      selected = undefined;
      render('Publishing configuration… Do not resubmit.');
      void publishOwnedConfiguration(request, target, expected, controller.signal).then(
        (result) => {
          if (stopped || pending !== controller) return;
          pending = undefined;
          if (result.state !== 'ready') {
            failure(result.state, true);
            return;
          }
          render(
            `Publication acknowledged for revision ${result.data.revision}, generation ${result.data.generation}. Refresh publication to verify its current state. Runtime readiness remains unknown.`,
          );
        },
      );
    });
    section.append(cancel, confirm);
    root.replaceChildren(section);
    title.focus();
  }
  function dispose() {
    if (stopped) return;
    stopped = true;
    ++epoch;
    clearInput();
    pending?.abort();
    pending = undefined;
    current = undefined;
    selected = undefined;
    page?.removeEventListener('pagehide', dispose);
    root.replaceChildren();
  }
  page?.addEventListener('pagehide', dispose);
  void load(null);
  return Object.freeze({ dispose });
}
