const API_URL = '/api';

let state = {
  memory: Array(16).fill(null).map(() => Array(8).fill(0)),
  pc: 0,
  executedPc: 0,
  registers: { R0: 0, R1: 0, R2: 0, R3: 0, R4: 0, R5: 0, Q: 0 },
  flags: { Z: 0, F3: 0, OVR: 0, C4: 0 },
  outputY: 0,
  mode: 'LOAD',
  stepMode: true
};

const demoActions = {
  0: "D → R4 (Low B)", 
  1: "D → R2 (Low A)",
  2: "Опер. (Low) → R4", 
  3: "D → R5 (High B)",
  4: "D → R1 (High A)",
  5: "Опер. (High) → R5",
  6: "Вывод R4 (Y)",
  7: "Вывод R5 (Y), конец"
};

function getSwitchVal(bits) {
  let val = 0;
  bits.forEach((id, i) => {
    const el = document.getElementById(id);
    if (el && el.checked) val |= (1 << i);
  });
  return val;
}

function setLeds(prefix, value) {
  for (let i = 0; i < 4; i++) {
    const bit = (value >> i) & 1;
    const led = document.getElementById(`led-${prefix}-${i}`);
    if (led) led.classList.toggle('on', bit === 1);
  }
}

async function fetchState() {
  try {
    const res = await fetch(`${API_URL}/state`);
    state = await res.json();
    updateUI();
  } catch (e) { console.error(e); }
}

async function apiCall(endpoint, method = 'POST', body = null) {
  try {
    const res = await fetch(`${API_URL}${endpoint}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : null
    });
    const data = await res.json();
    if (data.state) {
      state = data.state;
      updateUI();
    }
  } catch (e) { console.error(e); }
}

// ОБНОВЛЕННЫЙ ВЫВОД РЕЗУЛЬТАТА (Знаковое и Беззнаковое)
function updateResult() {
  const high = state.registers.R5 || 0;
  const low = state.registers.R4 || 0;
  const fullBin = (high << 4) | low;
  
  const isNegative = (fullBin & 0x80) !== 0;
  const signedVal = isNegative ? fullBin - 256 : fullBin;
  
  document.getElementById('result-bin').textContent = fullBin.toString(2).padStart(8, '0');
  document.getElementById('result-dec').innerHTML = isNegative 
    ? `<span style="color:#ff5555">${signedVal}</span> <span style="font-size:0.8em;color:#888">(беззнак: ${fullBin})</span>` 
    : `${fullBin}`;
}

function updateUI() {
  const tbody = document.getElementById('memory-body');
  if (tbody) {
    tbody.innerHTML = '';
    for (let addr = 0; addr < 16; addr++) {
      const tr = document.createElement('tr');
      if (addr === (state.executedPc !== undefined ? state.executedPc : state.pc)) {
        tr.classList.add('active-row');
      }
      let actionText = demoActions[addr] || "";
      let rowHtml = `<td>${addr.toString(2).padStart(4, '0')}</td>`;
      if (state.memory[addr]) {
        for (let t = 0; t < 8; t++) {
          rowHtml += `<td>${state.memory[addr][t].toString(2).padStart(4, '0')}</td>`;
        }
      } else {
        for (let t = 0; t < 8; t++) rowHtml += `<td>0000</td>`;
      }
      rowHtml += `<td>${actionText}</td>`;
      tr.innerHTML = rowHtml;
      tbody.appendChild(tr);
    }
  }

  for (let i = 0; i <= 5; i++) {
    const regEl = document.getElementById(`reg-r${i}`);
    if (regEl) {
      regEl.textContent = (state.registers[`R${i}`] || 0).toString(2).padStart(4, '0');
    }
  }

  updateResult();

  const muxVal = getSwitchVal(['sa1', 'sa2', 'sa3']);
  const addrVal = getSwitchVal(['sa8', 'sa9', 'sa10', 'sa11']);

  let dataLedValue = 0;
  if (muxVal === 0) {
    dataLedValue = state.pc;
  } else if (muxVal === 1) {
    dataLedValue = state.outputY;
  } else if (muxVal === 2) {
    dataLedValue = (state.flags.C4 << 3) | (state.flags.OVR << 2) | (state.flags.F3 << 1) | state.flags.Z;
  }
  setLeds('data', dataLedValue);

  const currentMC = state.memory[state.executedPc] || [0,0,0,0,0,0,0,0];
  setLeds('mc', currentMC[muxVal]);

  const currentReadAddr = (state.mode === 'RUN') ? state.pc : addrVal;
  const memoryMC = state.memory[currentReadAddr] || [0,0,0,0,0,0,0,0];
  setLeds('mem', memoryMC[muxVal]);

  document.getElementById('sa12-load')?.classList.toggle('active', state.mode === 'LOAD');
  document.getElementById('sa12-run')?.classList.toggle('active', state.mode === 'RUN');
}

document.addEventListener('DOMContentLoaded', () => {
  fetchState();

  ['sa1','sa2','sa3','sa4','sa5','sa6','sa7','sa8','sa9','sa10','sa11'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', updateUI);
  });

  document.getElementById('sa12-load')?.addEventListener('click', () => apiCall('/mode', 'POST', { mode: 'LOAD' }));
  document.getElementById('sa12-run')?.addEventListener('click', () => apiCall('/mode', 'POST', { mode: 'RUN' }));

  document.getElementById('sa13-step')?.addEventListener('click', (e) => {
    e.target.classList.add('active');
    document.getElementById('sa13-auto')?.classList.remove('active');
    apiCall('/stepmode', 'POST', { stepMode: true });
  });
  document.getElementById('sa13-auto')?.addEventListener('click', (e) => {
    e.target.classList.add('active');
    document.getElementById('sa13-step')?.classList.remove('active');
    apiCall('/stepmode', 'POST', { stepMode: false });
  });

  document.getElementById('btn-load')?.addEventListener('click', () => {
    if (state.mode !== 'LOAD') return alert('Переключите режим в ЗАГРУЗКА');
    const address = getSwitchVal(['sa8', 'sa9', 'sa10', 'sa11']);
    const tetrad = getSwitchVal(['sa1', 'sa2', 'sa3']);
    const value = getSwitchVal(['sa4', 'sa5', 'sa6', 'sa7']);
    apiCall('/load', 'POST', { address, tetrad, value });
  });

  document.getElementById('btn-start')?.addEventListener('click', () => {
    if (state.mode === 'LOAD') {
      const addr = getSwitchVal(['sa8', 'sa9', 'sa10', 'sa11']);
      alert(`Начальная установка выполнена! Программа будет выполняться с адреса ${addr.toString(2).padStart(4, '0')}`);
      apiCall('/init-pc', 'POST', { pc: addr });
    } else if (state.mode === 'RUN') {
      if (state.stepMode) {
        apiCall('/step');
      } else {
        apiCall('/run', 'POST', { steps: 10 });
      }
    }
  });

  // ОБНОВЛЕННАЯ ПРОВЕРКА (Разрешаем от -128 до 255)
  document.getElementById('btn-custom-calc')?.addEventListener('click', () => {
    const num1 = parseInt(document.getElementById('calc-num1').value, 10);
    const num2 = parseInt(document.getElementById('calc-num2').value, 10);
    const op = document.getElementById('calc-op').value;

    if (isNaN(num1) || isNaN(num2)) {
      return alert('Ошибка: Введите корректные числа.');
    }
    
    // Проверка диапазона 8-битного регистра (позволяем вводить до 255 беззнаково)
    if (num1 < -128 || num1 > 255 || num2 < -128 || num2 > 255) {
      return alert('Ошибка диапазона! Допустимы числа от -128 до 255.');
    }

    // Проверка на переполнение результата
    const result = op === '+' ? num1 + num2 : num1 - num2;
    if (result < -128 || result > 255) {
      return alert(`Ошибка переполнения! Результат (${result}) не помещается в 8-битный регистр (допустимо от -128 до 255).`);
    }

    apiCall('/load-custom', 'POST', { num1, num2, op });
  });

  document.getElementById('btn-reset')?.addEventListener('click', () => apiCall('/reset'));
});
