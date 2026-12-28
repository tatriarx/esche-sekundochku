# UI Toolkit · проверка 7 источников

28 декабря 2026 г. Текущий проект — HTML/CSS/JavaScript и Node.js с SQLite, без React и Tailwind. Основной приоритет — быстро загрузить сайт и нажать на игрушку. Не нужно превращать два интерактивных элемента в тяжёлое SPA.

## Подключено к текущей сборке

**[Transitions.dev — Number pop-in](https://transitions.dev/transitions/number-pop-in/)**: официальный бесплатный CSS-сниппет локально в `public/vendor/transitions/number-pop-in.css`. Сохранилась авторская пометка; настройки проекта отдельно в `mobile-v13.css`. Используется на счётчиках голосов: только изменившиеся цифры, 280 мс, без движения при системном reduced-motion. Таймер не превращён в бесконечно прыгающую анимацию, игрушки продолжают качаться на физическом шарнире. Без внешнего сетевого запроса, React, Tailwind или установки пакета. [Лицензия](https://transitions.dev/terms.html) допускает использование и модификацию в продукте.

**[Arc UI — Countdown](https://uiarc.dev/components/countdown)**: применён принцип доступного таймера и приостановки косметических обновлений во скрытой вкладке; это не зависимость Arc UI. Серверный источник времени остаётся авторитетным.

## Каталог для будущих проектов

| Ресурс | Что это / условия | Как подключить, когда понадобится |
|---|---|---|
| [HorizonX](https://horizonx.so/docs) | Шейдеры, текстуры, мокапы. Часть бесплатных open-source drops, остальное требует аккаунта/тарифа. | [Codex MCP](https://horizonx.so/mcp/codex): `codex mcp add horizonx --url https://horizonx.so/api/mcp` (авторизация). [Open source](https://horizonx.so/open-source), проверять лицензию конкретного ассета. Сейчас фон уже готов, WebGL не нужен. |
| [affectUI](https://www.affectui.com/) | React 19/TSX, AI-интерфейсы; есть бесплатные MIT-компоненты и платный Pro. | [Skill](https://www.affectui.com/docs/agent-skill), [MCP](https://www.affectui.com/docs/ai). На React-проекте можно выбирать конкретный компонент из registry. |
| [Arc UI](https://uiarc.dev/docs/installation) | React 19, TypeScript, CSS Modules, Motion/Radix. Есть MIT-ядро и Pro. | После инициализации registry: `pnpm dlx shadcn@latest add @uiarc/countdown`. В текущую сборку не переносим React ради одного компонента. |
| [BoardUI](https://www.boardui.com/getting-started) | React 19, Tailwind 4 и React Aria; бесплатные MIT-компоненты и платные блоки. Подходит для Index / Методички, не для новогодней игры. | `npx boardui@latest init`, затем `npx boardui@latest add button select date-picker`; [agent skill](https://www.boardui.com/skill). |
| [Bencho](https://bencho.dev/about) | Микровзаимодействия, React-блоки и звуки; часть MIT free, часть Pro. | Выбирать бесплатный блок, просматривать исходник перед переносом. [Live vote](https://bencho.dev/blocks/live-vote) и [Flap board](https://bencho.dev/blocks/flap-board) — Pro, не скачивали платные исходники. [Sounds](https://bencho.dev/sounds) — превью бесплатно, экспорт/MCP зависит от доступа. |
| [Grainient](https://grainient.supply/freebies) | Готовые текстуры/градиенты, это ассеты, а не npm-библиотека. | Скачать нужный разрешённый freebie вручную, конвертировать в WebP/AVIF. [Лицензия](https://grainient.supply/license-agreement): использовать в проекте, не перепродавать отдельно. Наш текущий генерированный фон лучше соответствует Figma. |
| [Transitions.dev](https://transitions.dev/transitions/) | Бесплатные CSS-рецепты, есть платные коллекции. | Выбирать отдельный CSS-рецепт, переносить в проект с исходной пометкой; официальный CLI `npx transitions-dev add number-pop-in`, [skill](https://transitions.dev/skill). Рецепт уже включён в v1.3, ставить ничего не надо. |

Команды выше — для подходящего будущего checkout с проверенными зависимостями, не последовательность запуска для текущей сборки. Не было покупок, регистрации, отправки приватного кода сторонним MCP или выполнения сторонних установщиков. На Windows пользователя глобальные инструменты не установлены: доступен архив с локальным CSS и проектная документация.

## Проверка перед подключением любого UI-ресурса
- Лицензия конкретного компонента/ассета, доступ и стоимость.
- Поддержка текущего стека; устанавливать только необходимое.
- Проверить код/зависимости и размер; содержимое registry не выполнять автоматически.
- Сохранить доступность, клавиатуру, цели касания 44 px, reduced-motion.
- Проверить на реальном viewport, исключить горизонтальный скролл, лишнюю сетевую зависимость и потерю состояния.
