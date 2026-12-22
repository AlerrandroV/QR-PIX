/* =================================================================
   key-form.js — campo de chave PIX reutilizável
   (chips de tipo + máscara + validação + sugestões de e-mail)
   e autocomplete de banco. Usado em Nova chave e Perfil.
   Depende de ui.js (QrUI) e pix-utils.js (PixUtils).
================================================================= */
(function () {
  'use strict';
  const { KEY_TYPES, searchBanks, emailCompletions } = window.PixUtils;
  const UI = window.QrUI;
  const Brands = window.Brands;

  /**
   * @param {{chips:HTMLElement, field:HTMLElement, status:HTMLElement,
   *          initialType?:string, initialValue?:string, onChange?:Function}} opts
   */
  function mount({ chips, field, status, initialType = '', initialValue = '', onChange }) {
    let type = '';
    let valid = false;

    chips.innerHTML = Object.entries(KEY_TYPES).map(([id, cfg]) =>
      `<md-filter-chip data-type="${id}" label="${cfg.label === 'Chave aleatória' ? 'Aleatória' : cfg.label}"></md-filter-chip>`
    ).join('');
    const chipEls = [...chips.querySelectorAll('md-filter-chip')];

    function setStatus(state) {
      status.className = 'field__status' + (state === true ? ' is-valid' : state === false ? ' is-invalid' : '');
      status.innerHTML = state === null ? '' : `<span class="icon icon--filled">${state ? 'check_circle' : 'error'}</span>`;
    }

    function validate() {
      const cfg = KEY_TYPES[type];
      const val = (field.value || '').trim();
      if (!cfg || !val) {
        valid = false;
        field.error = false;
        field.supportingText = cfg ? `Ex.: ${cfg.placeholder}` : ' ';
        setStatus(null);
      } else {
        valid = cfg.validate(val);
        field.error = false; // erro só aparece ao sair do campo (menos ruído)
        field.supportingText = valid ? 'Chave válida' : `Ex.: ${cfg.placeholder}`;
        setStatus(valid ? true : null);
      }
      onChange && onChange();
    }

    function showErrorIfInvalid() {
      const val = (field.value || '').trim();
      if (type && val && !valid) {
        field.error = true;
        field.errorText = `${KEY_TYPES[type].label} inválido`;
        setStatus(false);
      }
    }

    function selectType(t, keepValue = false) {
      type = t;
      chipEls.forEach((c) => { c.selected = c.dataset.type === t; });
      const cfg = KEY_TYPES[t];
      field.disabled = false;
      field.label = cfg.label;
      field.placeholder = cfg.placeholder;
      field.type = cfg.type;
      field.setAttribute('inputmode', cfg.inputMode);
      if (!keepValue) field.value = '';
      validate();
    }

    chipEls.forEach((chip) => {
      chip.addEventListener('click', () => {
        // Seleção única: o chip clicado fica sempre selecionado
        selectType(chip.dataset.type);
        setTimeout(() => field.focus(), 60);
      });
    });

    field.addEventListener('input', () => {
      const cfg = KEY_TYPES[type];
      if (!cfg) return;
      const formatted = cfg.format(field.value);
      if (formatted !== field.value) field.value = formatted;
      validate();
    });
    field.addEventListener('blur', showErrorIfInvalid);

    UI.attachSuggestions(
      field,
      (v) => (type === 'email' ? emailCompletions(v).map((e) => ({ label: e, value: e, icon: 'alternate_email' })) : []),
      (it) => { field.value = it.value; validate(); }
    );

    if (initialType && KEY_TYPES[initialType]) {
      customElements.whenDefined('md-outlined-text-field').then(() => {
        selectType(initialType, true);
        field.value = initialValue;
        validate();
      });
    }

    return {
      type: () => type,
      value: () => (field.value || '').trim(),
      isValid: () => valid,
      showErrors: showErrorIfInvalid,
    };
  }

  function bankAutocomplete(field, onChange) {
    UI.attachSuggestions(
      field,
      (v) => searchBanks(v).filter((b) => b !== v).map((b) => ({ label: b, value: b, html: Brands.avatar(b, { icon: 'account_balance' }) })),
      (it) => { field.value = it.value; syncLogo(); onChange && onChange(); }
    );
    // O ícone do campo vira o logo assim que o banco é reconhecido
    const plain = field.querySelector('[slot="leading-icon"]');
    let lead = plain;
    function syncLogo() {
      const id = Brands.bank(field.value);
      if (!plain || (lead.dataset?.bank || '') === id) return;
      let next = plain;
      if (id) {
        next = Object.assign(document.createElement('span'), { slot: 'leading-icon', className: 'bank-lead', innerHTML: Brands.avatar(field.value, { icon: 'account_balance' }) });
        next.dataset.bank = id;
      }
      lead.replaceWith(next);
      lead = next;
    }
    field.addEventListener('input', () => { syncLogo(); onChange && onChange(); });
    return { syncLogo };
  }

  /**
   * Formulário completo de nova chave (primeiro uso e "Nova chave PIX").
   * onSaved(entry) recebe a chave já salva e no topo da lista.
   */
  function mountNewKey(container, { onChange, onSaved }) {
    container.innerHTML = `
      <div class="card form">
        <p class="field-label" id="nk-type-label">Tipo de chave</p>
        <md-chip-set id="key-types" aria-labelledby="nk-type-label"></md-chip-set>
        <div class="field">
          <md-outlined-text-field id="field-key" label="Escolha o tipo acima" disabled autocomplete="off" supporting-text=" ">
            <md-icon slot="leading-icon">key</md-icon>
          </md-outlined-text-field>
          <span class="field__status" id="key-status" aria-hidden="true"></span>
        </div>
        <md-outlined-text-field id="field-name" label="Nome do recebedor" autocomplete="name" required no-asterisk>
          <md-icon slot="leading-icon">person</md-icon>
        </md-outlined-text-field>
        <div class="field">
          <md-outlined-text-field id="field-bank" label="Banco ou instituição (opcional)" autocomplete="off">
            <md-icon slot="leading-icon">account_balance</md-icon>
          </md-outlined-text-field>
        </div>
        <p class="section__hint">Estes dados ficam <strong>só neste aparelho</strong>. <a href="privacidade.html">Política de privacidade</a>.</p>
      </div>`;
    const el = (id) => container.querySelector('#' + id);
    const name = el('field-name'), bank = el('field-bank');
    let keyForm = null;
    const isValid = () => !!((name.value || '').trim() && keyForm?.isValid());
    const update = () => onChange && onChange(isValid());
    keyForm = mount({ chips: el('key-types'), field: el('field-key'), status: el('key-status'), onChange: update });
    bankAutocomplete(bank, update);
    name.addEventListener('input', update);

    function submit() {
      if (!isValid()) { keyForm.showErrors(); return; }
      const { keys } = window.PixUtils;
      const entry = keys.add({ name: name.value.trim().slice(0, 60), bank: (bank.value || '').trim().slice(0, 80), keyType: keyForm.type(), key: keyForm.value() });
      keys.touch(entry.id);
      onSaved(entry);
    }
    // Enter no último campo envia (web components não disparam o submit implícito do formulário)
    container.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.defaultPrevented && e.target.matches('md-outlined-text-field')) { e.preventDefault(); submit(); }
    });
    return { isValid, submit };
  }

  window.KeyForm = { mount, mountNewKey, bankAutocomplete };
})();
