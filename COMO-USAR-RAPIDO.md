# Como usar (rápido)

## O que é
`TaskManagerHack.dll` é injetada no **Gerenciador de Tarefas** (`Taskmgr.exe`) e faz hook de `NtQuerySystemInformation` para ocultar um processo pelo nome na lista.

## 1) Compilar (só 1 vez)
Você precisa do **Visual Studio** com "Desenvolvimento para desktop com C++".

1. Abra `TaskManagerHack.sln`
2. Selecione configuração **Release** e plataforma **x64** (para Windows 64-bit)
3. Build > Build Solution (`Ctrl+Shift+B`)
4. A DLL sai em algo como `x64\Release\TaskManagerHack.dll`

> Se seu Windows/Task Manager for 32-bit, compile em x86.

## 2) Usar (modo rápido)
1. Clique com botão direito em **`Usar.bat`** > **Executar como administrador**
2. O script abre o Gerenciador de Tarefas (se não estiver aberto) e injeta a DLL
3. Vai aparecer uma janela de console pedindo:
   - `Name of process to hide:`
4. Digite o nome do processo, por exemplo: `notepad.exe`
5. Olhe no Gerenciador de Tarefas: o processo some da lista
6. Para parar/desinjetar: digite `q` na mesma janela e Enter

## 3) Usar manual (PowerShell)
```powershell
# como Administrador
.\Injetar.ps1 -Dll ".\x64\Release\TaskManagerHack.dll"
```

## Observações importantes
- A DLL é injetada **no Task Manager**, não no processo escondido.
- O código atual esconde **um nome por vez** (o último digitado substitui o anterior).
- Digitar `q` restaura o hook e descarrega a DLL.
- Se o Gerenciador de Tarefas for reiniciado, a injeção some — é só rodar de novo.
- Alguns antivírus podem alertar sobre injeção de DLL/hook; isso é esperado pelo tipo de ferramenta.
- Só funciona enquanto o console da DLL estiver ativo (não feche à força; use `q`).
