import { analyzeReleaseTags, normalizeCanonicalTitle } from './catalogIdentity';
import { PLATFORMS, type ConsolePlatformId } from './platforms';

export interface BuiltinCatalogEntry {
  title: string;
  platform: 'nes' | 'md' | 'snes';
  genre: string;
  year: string;
  developer: string;
  players: string;
  description: string;
  libretroName: string;
  aliases?: string[];
}

export interface CatalogBaselineResult {
  matchedBuiltin: boolean;
  canonicalTitle: string;
  libretroName?: string;
  genre: string;
  year: string;
  developer: string;
  players: string;
  description: string;
}

const GENRE_TRANSLATION_MAP: Array<[RegExp, string]> = [
  [/\bbeat[\s'-]*em[\s'-]*up\b|\bbrawler\b/i, 'Драки (Beat ’em up)'],
  [/\bshoot[\s'-]*em[\s'-]*up\b|\bshmup\b/i, 'Скролл-шутер'],
  [/\brun\s*(?:and|&|’n’|'n')\s*gun\b/i, 'Боевик (Run & Gun)'],
  [/\baction[\s/-]*(?:adventure|rpg)\b/i, 'Экшен-приключения'],
  [/\brole[\s'-]*playing\b|\bjrpg\b|\brpg\b/i, 'Ролевая игра (RPG)'],
  [/\bplatform(?:er)?\b/i, 'Платформер'],
  [/\bfighting\b/i, 'Файтинг'],
  [/\bracing\b|\bdriving\b/i, 'Гонки'],
  [/\bpuzzle\b/i, 'Головоломка'],
  [/\bstrategy\b|\btactics\b/i, 'Стратегия'],
  [/\bsimulation\b|\bsim\b/i, 'Симулятор'],
  [/\badventure\b/i, 'Приключения'],
  [/\bsports?\b|\bfootball\b|\bsoccer\b|\bhockey\b|\bbasketball\b/i, 'Спорт'],
  [/\bshooter\b|\bfps\b/i, 'Шутер'],
  [/\baction\b/i, 'Экшен'],
  [/\barcade\b/i, 'Аркада'],
  [/\bpinball\b/i, 'Пинбол'],
  [/\bboard\b|\bcard\b/i, 'Настольная игра'],
  [/\bcompilation\b|\bmulticart\b/i, 'Сборник игр'],
];

export function translateGenreToRussian(rawGenre?: string, fallbackPlatform?: string): string {
  const clean = (rawGenre || '').trim();
  if (!clean) {
    if (fallbackPlatform && fallbackPlatform in PLATFORMS) {
      return PLATFORMS[fallbackPlatform as ConsolePlatformId].shortLabel;
    }
    return 'Ретро-игра';
  }
  // If already Russian (contains Cyrillic) and isn't a raw English mix, normalize lightly
  if (/[а-яА-ЯёЁ]/.test(clean) && !/\b(?:action|platform|rpg|shooter|fighting|racing)\b/i.test(clean)) {
    return clean;
  }
  for (const [re, ru] of GENRE_TRANSLATION_MAP) {
    if (re.test(clean)) return ru;
  }
  return clean;
}

export const RETRO_CATALOG_DB: BuiltinCatalogEntry[] = [
  // =========================================================================
  // NES / DENDY / FAMICOM
  // =========================================================================
  {
    title: 'Super Mario Bros.',
    platform: 'nes',
    genre: 'Платформер',
    year: '1985',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Культовый платформер о приключениях водопроводчика Марио в Грибном королевстве. Спасите принцессу Пич от коварного Боузера через 8 ярких миров с секретными трубами и бонусами.',
    libretroName: 'Super Mario Bros. (World)',
    aliases: ['Super Mario', 'Марио', 'Супер Марио'],
  },
  {
    title: 'Super Mario Bros. 2',
    platform: 'nes',
    genre: 'Платформер',
    year: '1988',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Необычное продолжение с четырьмя играбельными героями — Марио, Луиджи, Пич и Тоадом. Герои выдёргивают овощи из земли и бросают их во врагов в волшебном мире Сонландии.',
    libretroName: 'Super Mario Bros. 2 (USA)',
  },
  {
    title: 'Super Mario Bros. 3',
    platform: 'nes',
    genre: 'Платформер',
    year: '1988',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Один из лучших платформеров 8-битной эпохи с картой мира, мини-играми и уникальными костюмами. Костюм енота позволяет Марио летать, а костюм лягушки — быстро плавать.',
    libretroName: 'Super Mario Bros. 3 (USA)',
    aliases: ['Марио 3'],
  },
  {
    title: 'Contra',
    platform: 'nes',
    genre: 'Боевик (Run & Gun)',
    year: '1988',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Легендарный ураганный боевик про спецназовцев Билла и Лэнса, сражающихся против инопланетной армии Красного Сокола. Кооператив на двоих, смена оружия и культовые битвы с боссами.',
    libretroName: 'Contra (USA)',
    aliases: ['Контра', 'Probotector', 'Gryzor'],
  },
  {
    title: 'Super C',
    platform: 'nes',
    genre: 'Боевик (Run & Gun)',
    year: '1990',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Динамичное продолжение Contra с видом сбоку и этапами с видом сверху. Новые виды мощного вооружения и напряжённые сражения в кооперативе против пришельцев.',
    libretroName: 'Super C (USA)',
    aliases: ['Super Contra', 'Супер Контра'],
  },
  {
    title: 'Contra Force',
    platform: 'nes',
    genre: 'Боевик (Run & Gun)',
    year: '1992',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Тактический боевик с выбором одного из четырёх бойцов отряда C-Force. У каждого персонажа уникальное оружие, прыжки и шкала апгрейдов в стиле Gradius.',
    libretroName: 'Contra Force (USA)',
  },
  {
    title: 'Battle City',
    platform: 'nes',
    genre: 'Экшен',
    year: '1985',
    developer: 'Namco',
    players: '1–2 игрока',
    description:
      'Знаменитые «Танчики» — защита штаба-орла от волн вражеской бронетехники в лабиринтах с разрушаемыми стенами. Есть кооператив на двоих и встроенный редактор карт.',
    libretroName: 'Battle City (Japan)',
    aliases: ['Танчики', 'Tank 1990'],
  },
  {
    title: "Chip 'n Dale: Rescue Rangers",
    platform: 'nes',
    genre: 'Платформер',
    year: '1990',
    developer: 'Capcom',
    players: '1–2 игрока',
    description:
      'Яркий кооперативный платформер по мотивам диснеевского мультсериала про Спасателей. Бурундуки Чип и Дейл бросают ящики во врагов, преодолевая гигантские комнаты и фабрики Толстопуза.',
    libretroName: "Chip 'n Dale - Rescue Rangers (USA)",
    aliases: ['Chip and Dale', 'Чип и Дейл'],
  },
  {
    title: "Chip 'n Dale: Rescue Rangers 2",
    platform: 'nes',
    genre: 'Платформер',
    year: '1993',
    developer: 'Capcom',
    players: '1–2 игрока',
    description:
      'Вторая часть приключений команды Спасателей с улучшенной анимацией, мини-играми и новыми трюками в паре. Остановите Толстопуза, задумавшего похитить Урну Фараона.',
    libretroName: "Chip 'n Dale - Rescue Rangers 2 (USA)",
    aliases: ['Чип и Дейл 2'],
  },
  {
    title: 'DuckTales',
    platform: 'nes',
    genre: 'Платформер',
    year: '1989',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Утиные истории со Скруджем МакДаком в роли искателя сокровищ. Трость-пого позволяет прыгать выше и разбивать врагов на пяти нелинейных уровнях от Амазонки до Луны.',
    libretroName: 'DuckTales (USA)',
    aliases: ['Duck Tales', 'Утиные истории'],
  },
  {
    title: 'DuckTales 2',
    platform: 'nes',
    genre: 'Платформер',
    year: '1993',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Продолжение хита Capcom, где Скрудж собирает фрагменты карты сокровищ МакДаков. Винт Разболтайло модифицирует трость новыми способностями для поиска тайников.',
    libretroName: 'DuckTales 2 (USA)',
    aliases: ['Утиные истории 2'],
  },
  {
    title: 'Darkwing Duck',
    platform: 'nes',
    genre: 'Платформер',
    year: '1992',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Чёрный Плащ выходит на улицы Сен-Канара против организации В.А.О.Н. Используйте газовый пистолет со спецпатронами и плащ-щит в духе серии Mega Man.',
    libretroName: 'Darkwing Duck (USA)',
    aliases: ['Чёрный Плащ', 'Черный плащ'],
  },
  {
    title: 'Battletoads',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1991',
    developer: 'Rare',
    players: '1–2 игрока',
    description:
      'Хардкорный шедевр Rare с уморительными добиваниями и разнообразными этапами: от кулачных боёв до турбо-тоннеля на реактивных скутерах. Классика испытаний на реакцию.',
    libretroName: 'Battletoads (USA)',
    aliases: ['Боевые жабы'],
  },
  {
    title: 'Battletoads & Double Dragon',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1993',
    developer: 'Rare',
    players: '1–2 игрока',
    description:
      'Кроссовер Боевых Жаб и братьев Билли и Джимми Ли против союза Тёмной Королевы и Теневого Босса. Семь динамичных уровней с космолётами, динамитом и яркой графикой.',
    libretroName: 'Battletoads-Double Dragon (USA)',
    aliases: ['Battletoads and Double Dragon', 'Battletoads Double Dragon'],
  },
  {
    title: 'Teenage Mutant Ninja Turtles',
    platform: 'nes',
    genre: 'Экшен',
    year: '1989',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Первая часть приключений Черепашек-ниндзя на NES: исследование города с видом сверху и платформинг с переключением между всеми четырьмя братьями на лету.',
    libretroName: 'Teenage Mutant Ninja Turtles (USA)',
    aliases: ['TMNT', 'Черепашки ниндзя'],
  },
  {
    title: 'Teenage Mutant Ninja Turtles II: The Arcade Game',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1990',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Классический аркадный beat ’em up на двоих про Черепашек-ниндзя. Сражайтесь против клана Фут, Бибопа, Рокстеди и Шреддера на улицах Нью-Йорка и в Технодроме.',
    libretroName: 'Teenage Mutant Ninja Turtles II - The Arcade Game (USA)',
    aliases: ['TMNT 2', 'TMNT II'],
  },
  {
    title: 'Teenage Mutant Ninja Turtles III: The Manhattan Project',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1991',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Вершина серии TMNT на Денди: Шреддер поднимает весь Манхэттен в небо! У каждой черепашки появилась уникальная супер-атака, а бои стали ещё зрелищнее.',
    libretroName: 'Teenage Mutant Ninja Turtles III - The Manhattan Project (USA)',
    aliases: ['TMNT 3', 'TMNT III'],
  },
  {
    title: 'Teenage Mutant Ninja Turtles: Tournament Fighters',
    platform: 'nes',
    genre: 'Файтинг',
    year: '1993',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Один из немногих полноценных 1-на-1 файтингов на 8-битной приставке. Семь бойцов, включая четырёх черепашек, Кейси Джонса и Шреддера со спецударами.',
    libretroName: 'Teenage Mutant Ninja Turtles - Tournament Fighters (USA)',
    aliases: ['TMNT Tournament Fighters'],
  },
  {
    title: 'Castlevania',
    platform: 'nes',
    genre: 'Экшен',
    year: '1986',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Готический боевик об охотнике на вампиров Саймоне Бельмонте, штурмующем замок графа Дракулы. Легендарный кнут, дополнительное оружие и культовый саундтрек.',
    libretroName: 'Castlevania (USA)',
  },
  {
    title: 'Castlevania III: Dracula’s Curse',
    platform: 'nes',
    genre: 'Экшен',
    year: '1989',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Эпическая третья часть с нелинейными маршрутами и возможностью брать напарников — мага Сайфу, акробата Гранта и дампира Алукарда.',
    libretroName: "Castlevania III - Dracula's Curse (USA)",
    aliases: ['Castlevania 3'],
  },
  {
    title: 'Ninja Gaiden',
    platform: 'nes',
    genre: 'Экшен',
    year: '1988',
    developer: 'Tecmo',
    players: '1 игрок',
    description:
      'Стремительный боевик о ниндзя Рю Хаябусе, первым на NES предложивший кинематографичные сюжетные заставки. Цепляйтесь за стены и рубите врагов катаной под драйвовый чиптюн.',
    libretroName: 'Ninja Gaiden (USA)',
    aliases: ['Shadow Warriors'],
  },
  {
    title: 'Ninja Gaiden II: The Dark Sword of Chaos',
    platform: 'nes',
    genre: 'Экшен',
    year: '1990',
    developer: 'Tecmo',
    players: '1 игрок',
    description:
      'Сиквел Ninja Gaiden с механикой теневых клонов, повторяющих атаки Рю, и погодными эффектами на уровнях вроде штормового ветра и темноты.',
    libretroName: 'Ninja Gaiden II - The Dark Sword of Chaos (USA)',
    aliases: ['Ninja Gaiden 2'],
  },
  {
    title: 'Ninja Gaiden III: The Ancient Ship of Doom',
    platform: 'nes',
    genre: 'Экшен',
    year: '1991',
    developer: 'Tecmo',
    players: '1 игрок',
    description:
      'Заключительная часть трилогии для 8-битной консоли с возможностью цепляться за потолки и удлинённым клинком Дракона.',
    libretroName: 'Ninja Gaiden III - The Ancient Ship of Doom (USA)',
    aliases: ['Ninja Gaiden 3'],
  },
  {
    title: 'Mega Man 2',
    platform: 'nes',
    genre: 'Экшен',
    year: '1988',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Визитная карточка серии о роботе Мегамене: выбирайте порядок прохождения восьми боссов и забирайте их уникальное оружие, чтобы победить доктора Вайли.',
    libretroName: 'Mega Man 2 (USA)',
    aliases: ['Rockman 2'],
  },
  {
    title: 'Mega Man 3',
    platform: 'nes',
    genre: 'Экшен',
    year: '1990',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Мегамен получает способность подката и верного робота-пса Раша для высоких прыжков. Сражения с восемью роботами и загадочным Протоменом.',
    libretroName: 'Mega Man 3 (USA)',
    aliases: ['Rockman 3'],
  },
  {
    title: 'Double Dragon II: The Revenge',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1989',
    developer: 'Technos Japan',
    players: '1–2 игрока',
    description:
      'Лучшая 8-битная часть уличных драк братьев Ли с кооперативом на двоих, ударом коленом в прыжке и ураганной вертушкой.',
    libretroName: 'Double Dragon II - The Revenge (USA)',
    aliases: ['Double Dragon 2'],
  },
  {
    title: 'River City Ransom',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1989',
    developer: 'Technos Japan',
    players: '1–2 игрока',
    description:
      'Свободные уличные драки с элементами RPG: зарабатывайте деньги с побеждённых хулиганов, покупайте еду и книги с новыми боевыми приёмами.',
    libretroName: 'River City Ransom (USA)',
    aliases: ['Street Gangs', 'Downtown Nekketsu Monogatari'],
  },
  {
    title: 'Felix the Cat',
    platform: 'nes',
    genre: 'Платформер',
    year: '1992',
    developer: 'Shimada Kikaku',
    players: '1 игрок',
    description:
      'Красочный платформер про кота Феликса и его волшебную сумку, превращающуюся в танк, самолёт, подлодку или зонтик.',
    libretroName: 'Felix the Cat (USA)',
    aliases: ['Кот Феликс'],
  },
  {
    title: 'Tiny Toon Adventures',
    platform: 'nes',
    genre: 'Платформер',
    year: '1991',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Кролик Бастер Банни спасает Бэбс из лап Монтаны Макса, выбирая перед каждым уровнем одного из трёх напарников с особыми талантами.',
    libretroName: 'Tiny Toon Adventures (USA)',
    aliases: ['Приключения Тини Тун'],
  },
  {
    title: 'Tiny Toon Adventures 2: Trouble in Wackyland',
    platform: 'nes',
    genre: 'Платформер',
    year: '1992',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Парк аттракционов в Причудландии: поезда, американские горки и водные спуски, где каждый из мультяшек участвует в отдельном испытании.',
    libretroName: 'Tiny Toon Adventures 2 - Trouble in Wackyland (USA)',
  },
  {
    title: 'Kirby’s Adventure',
    platform: 'nes',
    genre: 'Платформер',
    year: '1993',
    developer: 'HAL Laboratory',
    players: '1 игрок',
    description:
      'Финальный графический шедевр NES: розовый колобок Кирби заглатывает врагов и копирует более 20 способностей — от меча и огня до лазерного луча.',
    libretroName: "Kirby's Adventure (USA)",
    aliases: ['Kirbys Adventure', 'Кирби'],
  },
  {
    title: 'The Legend of Zelda',
    platform: 'nes',
    genre: 'Экшен-приключения',
    year: '1986',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Основоположник жанра приключенческих RPG с открытым миром Хайрул, десятками секретных пещер, девятью подземельями и сохранением прогресса на батарейке.',
    libretroName: 'Legend of Zelda, The (USA)',
    aliases: ['Legend of Zelda', 'Зельда'],
  },
  {
    title: 'Zelda II: The Adventure of Link',
    platform: 'nes',
    genre: 'Ролевая игра (RPG)',
    year: '1987',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Смелое продолжение с боковой боевой системой на мечах, магией, городами и прокачкой характеристик Линка.',
    libretroName: 'Zelda II - The Adventure of Link (USA)',
  },
  {
    title: 'Metroid',
    platform: 'nes',
    genre: 'Экшен-приключения',
    year: '1986',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Атмосферная научная фантастика про охотницу Самус Аран в нелинейных лабиринтах планеты Зебес. Ищите улучшения скафандра, чтобы открывать новые сектора.',
    libretroName: 'Metroid (USA)',
  },
  {
    title: 'Jackal',
    platform: 'nes',
    genre: 'Экшен',
    year: '1988',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Взрывной аркадный боевик на вооружённых джипах: спасайте военнопленных из вражеских лагерей и доставляйте их к вертолёту эвакуации.',
    libretroName: 'Jackal (USA)',
    aliases: ['Шакал'],
  },
  {
    title: 'Batman: The Video Game',
    platform: 'nes',
    genre: 'Экшен',
    year: '1989',
    developer: 'Sunsoft',
    players: '1 игрок',
    description:
      'Мрачный готический экшен по фильму Тима Бёртона с отскоками от стен, бэтарангами и шикарным бас-саундтреком Sunsoft.',
    libretroName: 'Batman - The Video Game (USA)',
    aliases: ['Batman', 'Бэтмен'],
  },
  {
    title: 'Prince of Persia',
    platform: 'nes',
    genre: 'Приключения',
    year: '1992',
    developer: 'Virgin Games',
    players: '1 игрок',
    description:
      'Реалистичная ротоскопическая анимация, смертельные ловушки и дуэли на саблях во дворце визиря Джафара. У вас ровно 60 минут, чтобы спасти принцессу.',
    libretroName: 'Prince of Persia (USA)',
    aliases: ['Принц Персии'],
  },
  {
    title: 'Bomberman',
    platform: 'nes',
    genre: 'Головоломка',
    year: '1985',
    developer: 'Hudson Soft',
    players: '1 игрок',
    description:
      'Взрывайте кирпичные лабиринты бомбами, собирайте бонусы дальности взрыва и детонатор, чтобы уничтожить врагов и найти потайную дверь.',
    libretroName: 'Bomberman (USA)',
    aliases: ['Бомбермен'],
  },
  {
    title: 'Tetris',
    platform: 'nes',
    genre: 'Головоломка',
    year: '1989',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Бессмертная головоломка Алексея Пажитнова в эталонной 8-битной версии Nintendo — выстраивайте падающие фигуры в сплошные линии.',
    libretroName: 'Tetris (USA)',
    aliases: ['Тетрис'],
  },
  {
    title: 'Dr. Mario',
    platform: 'nes',
    genre: 'Головоломка',
    year: '1990',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Собирайте цепочки из четырёх и более элементов одного цвета, чтобы очистить колбу от разноцветных вирусов. Захватывающий режим дуэли на двоих.',
    libretroName: 'Dr. Mario (Japan, USA)',
    aliases: ['Доктор Марио'],
  },
  {
    title: 'Lode Runner',
    platform: 'nes',
    genre: 'Головоломка',
    year: '1984',
    developer: 'Hudson Soft',
    players: '1 игрок',
    description:
      'Классика с 50 уровнями и редактором этапов: собирайте золото и прожигайте пол бластером, заманивая преследователей в ловушки.',
    libretroName: 'Lode Runner (USA)',
  },
  {
    title: 'Excitebike',
    platform: 'nes',
    genre: 'Гонки',
    year: '1984',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Заезды по мотокроссу с трамплинами, контролем перегрева двигателя и собственным конструктором трасс.',
    libretroName: 'Excitebike (Japan, USA)',
  },
  {
    title: 'Ice Climber',
    platform: 'nes',
    genre: 'Платформер',
    year: '1985',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Покоряйте 32 ледяные вершины с молотком в одиночку или вдвоём с другом, пробивая потолки и уворачиваясь от белых медведей.',
    libretroName: 'Ice Climber (USA, Europe)',
  },
  {
    title: 'Balloon Fight',
    platform: 'nes',
    genre: 'Аркада',
    year: '1985',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Аркадные воздушные бои на шариках: лопайте шары противников сверху и не попадитесь голодной рыбе у поверхности воды.',
    libretroName: 'Balloon Fight (USA)',
  },
  {
    title: 'Adventure Island',
    platform: 'nes',
    genre: 'Платформер',
    year: '1986',
    developer: 'Hudson Soft',
    players: '1 игрок',
    description:
      'Мастер Хиггинс мчится по тропическим островам на скейтборде, метая каменные топорики и подбирая фрукты для поддержания энергии.',
    libretroName: 'Adventure Island (USA)',
    aliases: ['Остров приключений'],
  },
  {
    title: 'Mighty Final Fight',
    platform: 'nes',
    genre: 'Драки (Beat ’em up)',
    year: '1993',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Юмористический тиби-ремейк аркадного хита Final Fight с системой опыта и спецприёмами для Коди, Хаггара и Гая.',
    libretroName: 'Mighty Final Fight (USA)',
  },
  {
    title: 'Punch-Out!!',
    platform: 'nes',
    genre: 'Спорт',
    year: '1987',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Легендарный аркадный бокс: уклоняйтесь от ударов колоритных чемпионов ринга, запоминайте их подсказки и проводите звёздные апперкоты.',
    libretroName: "Mike Tyson's Punch-Out!! (Japan, USA)",
    aliases: ["Mike Tyson's Punch-Out", 'Punch Out'],
  },
  {
    title: 'Bionic Commando',
    platform: 'nes',
    genre: 'Экшен',
    year: '1988',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Боевик без кнопки прыжка: перемещайтесь по уровням и раскачивайтесь над пропастями с помощью бионической руки-крюка.',
    libretroName: 'Bionic Commando (USA)',
  },
  {
    title: 'Life Force',
    platform: 'nes',
    genre: 'Скролл-шутер',
    year: '1988',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Зрелищный космический шутер на двоих со сменой горизонтальных и вертикальных этапов внутри гигантского живого организма Саламандры.',
    libretroName: 'Life Force (USA)',
    aliases: ['Salamander'],
  },
  {
    title: 'RoboCop',
    platform: 'nes',
    genre: 'Экшен',
    year: '1989',
    developer: 'Data East',
    players: '1 игрок',
    description:
      'Игра по культовому фантастическому фильму: патрулируйте улицы Детройта в роли Робокопа, уничтожая банды ED-209 и корпорацию OCP.',
    libretroName: 'RoboCop (USA)',
    aliases: ['Робокоп'],
  },
  {
    title: 'The Jungle Book',
    platform: 'nes',
    genre: 'Платформер',
    year: '1994',
    developer: 'Virgin Interactive',
    players: '1 игрок',
    description:
      'Маугли путешествует по индийским джунглям, раскачивается на лианах и собирает кристаллы под весёлую музыку мультфильма Disney.',
    libretroName: 'Jungle Book, The (USA)',
    aliases: ['Книга джунглей', 'Jungle Book'],
  },
  {
    title: 'Aladdin',
    platform: 'nes',
    genre: 'Платформер',
    year: '1994',
    developer: 'Virgin Interactive',
    players: '1 игрок',
    description:
      'Официальная 8-битная адаптация восточной сказки про Аладдина: крыши Аграбы, Пещера Чудес, ковёр-самолёт и схватка с визирем Джафаром.',
    libretroName: 'Aladdin (Europe)',
    aliases: ['Аладдин'],
  },
  {
    title: 'The Lion King',
    platform: 'nes',
    genre: 'Платформер',
    year: '1995',
    developer: 'Westwood Studios',
    players: '1 игрок',
    description:
      'Симба проходит путь от беззаботного львёнка до короля саванны, преодолевая кладбище слонов и битву со Шрамом на Скале Предков.',
    libretroName: 'Lion King, The (Europe)',
    aliases: ['Король Лев', 'Lion King'],
  },
  {
    title: 'Duck Hunt',
    platform: 'nes',
    genre: 'Шутер',
    year: '1984',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Классический тир для светового пистолета Zapper (или прицеливания мышью на экране): сбивайте уток и глиняные тарелочки под смех охотничьей собаки.',
    libretroName: 'Duck Hunt (World)',
    aliases: ['Утки'],
  },

  // =========================================================================
  // SEGA MEGA DRIVE / GENESIS
  // =========================================================================
  {
    title: 'Sonic the Hedgehog',
    platform: 'md',
    genre: 'Платформер',
    year: '1991',
    developer: 'Sonic Team / Sega',
    players: '1 игрок',
    description:
      'Скоростной символ Sega Mega Drive: синий ёжик Соник проносится через петли Green Hill Zone, собирая золотые кольца и срывая планы доктора Эггмана.',
    libretroName: 'Sonic The Hedgehog (USA, Europe)',
    aliases: ['Соник', 'Sonic 1'],
  },
  {
    title: 'Sonic the Hedgehog 2',
    platform: 'md',
    genre: 'Платформер',
    year: '1992',
    developer: 'Sonic Team / Sega',
    players: '1–2 игрока',
    description:
      'Сиквел с рыжим лисёнком Тейлзом, приёмом Spin Dash, новым режимом разделённого экрана на двоих и трансформацией в Супер Соника.',
    libretroName: 'Sonic The Hedgehog 2 (World)',
    aliases: ['Соник 2', 'Sonic 2'],
  },
  {
    title: 'Sonic the Hedgehog 3',
    platform: 'md',
    genre: 'Платформер',
    year: '1994',
    developer: 'Sonic Team / Sega',
    players: '1–2 игрока',
    description:
      'Огромные многоуровневые зоны Парящего Острова, три стихийных щита и знакомство с ехидной Наклзом.',
    libretroName: 'Sonic The Hedgehog 3 (USA)',
    aliases: ['Соник 3', 'Sonic 3'],
  },
  {
    title: 'Sonic & Knuckles',
    platform: 'md',
    genre: 'Платформер',
    year: '1994',
    developer: 'Sonic Team / Sega',
    players: '1–2 игрока',
    description:
      'Две самостоятельные сюжетные кампании за Соника и ехидну Наклза, умеющего планировать и карабкаться по стенам, ведущие к битве в космосе.',
    libretroName: 'Sonic & Knuckles (World)',
    aliases: ['Sonic and Knuckles'],
  },
  {
    title: 'Comix Zone',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1995',
    developer: 'Sega Technical Institute',
    players: '1 игрок',
    description:
      'Стильный экшен, действие которого разворачивается прямо на страницах нарисованного комикса! Художник Скетч Тёрнер перепрыгивает из кадра в кадр, рвёт бумагу и дерётся с мутантами.',
    libretroName: 'Comix Zone (USA)',
    aliases: ['Комикс Зон'],
  },
  {
    title: 'Streets of Rage',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1991',
    developer: 'Sega',
    players: '1–2 игрока',
    description:
      'Трое бывших полицейских — Аксель, Блейз и Адам — очищают ночной мегаполис от преступного синдиката Мистера Икс под легендарную музыку Юдзо Косиро.',
    libretroName: 'Streets of Rage (World)',
    aliases: ['Bare Knuckle', 'Улицы ярости'],
  },
  {
    title: 'Streets of Rage 2',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1992',
    developer: 'Ancient / Sega',
    players: '1–2 игрока',
    description:
      'Эталонный beat ’em up на 16 бит с крупными спрайтами, индивидуальными суперударами для каждого из четырёх бойцов и незабываемым клубным саундтреком.',
    libretroName: 'Streets of Rage 2 (USA)',
    aliases: ['Bare Knuckle II', 'Улицы ярости 2'],
  },
  {
    title: 'Streets of Rage 3',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1994',
    developer: 'Sega',
    players: '1–2 игрока',
    description:
      'Добавлены бег, увороты, развилки сюжета с несколькими концовками и скрытые играбельные персонажи — кенгуру Роо, Шива и Эш.',
    libretroName: 'Streets of Rage 3 (USA)',
    aliases: ['Bare Knuckle III', 'Улицы ярости 3'],
  },
  {
    title: 'Golden Axe',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1989',
    developer: 'Sega',
    players: '1–2 игрока',
    description:
      'Фэнтезийный боевик на мечах и магии: варвар Акс, амазонка Тайрис и гном Гилиус верхом на драконах сражаются с армией Смертоносца.',
    libretroName: 'Golden Axe (World)',
    aliases: ['Золотая секира'],
  },
  {
    title: 'Golden Axe III',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1993',
    developer: 'Sega',
    players: '1–2 игрока',
    description:
      'Третья глава саги с четырьмя новыми героями (включая человека-пантеру и великана), совместной магией и выбором пути прохождения.',
    libretroName: 'Golden Axe III (Japan)',
    aliases: ['Golden Axe 3'],
  },
  {
    title: 'Earthworm Jim',
    platform: 'md',
    genre: 'Платформер',
    year: '1994',
    developer: 'Shiny Entertainment',
    players: '1 игрок',
    description:
      'Сумасшедший юмористический платформер про червяка в космическом суперскафандре: стреляйте из бластера, цепляйтесь головой-хлыстом и спасайте принцессу Как-её-там.',
    libretroName: 'Earthworm Jim (USA)',
    aliases: ['Червяк Джим'],
  },
  {
    title: 'Earthworm Jim 2',
    platform: 'md',
    genre: 'Платформер',
    year: '1995',
    developer: 'Shiny Entertainment',
    players: '1 игрок',
    description:
      'Ещё больше абсурдных мини-игр и необычных уровней: полёты на склизкой сопле Снотта, викторины, ловля щенков и спасение от Злобного Психоворона.',
    libretroName: 'Earthworm Jim 2 (USA)',
    aliases: ['Червяк Джим 2'],
  },
  {
    title: 'Mortal Kombat',
    platform: 'md',
    genre: 'Файтинг',
    year: '1993',
    developer: 'Probe / Midway',
    players: '1–2 игрока',
    description:
      'Первый оцифрованный файтинг о смертельном турнире: Лю Кан, Скорпион, Саб-Зиро, Соня, Джонни Кейдж, секретный код крови и легендарные Fatality.',
    libretroName: 'Mortal Kombat (World)',
    aliases: ['Мортал Комбат', 'MK1'],
  },
  {
    title: 'Mortal Kombat II',
    platform: 'md',
    genre: 'Файтинг',
    year: '1994',
    developer: 'Probe / Midway',
    players: '1–2 игрока',
    description:
      'Мрачная атмосфера Внешнего Мира, 12 бойцов, включая Китану, Милину, Бараку и Джакса, по два Fatality у каждого и смешные добивания Babality и Friendship.',
    libretroName: 'Mortal Kombat II (World)',
    aliases: ['Mortal Kombat 2', 'MK2'],
  },
  {
    title: 'Ultimate Mortal Kombat 3',
    platform: 'md',
    genre: 'Файтинг',
    year: '1996',
    developer: 'Avalanche / Midway',
    players: '1–2 игрока',
    description:
      'Вершина серии на Mega Drive: более 20 бойцов, быстрые серии-комбо, кнопка бега, пробивание арен и турниры до 8 игроков.',
    libretroName: 'Ultimate Mortal Kombat 3 (USA)',
    aliases: ['UMK3', 'Mortal Kombat 3 Ultimate', 'Mortal Kombat 3'],
  },
  {
    title: 'Aladdin',
    platform: 'md',
    genre: 'Платформер',
    year: '1993',
    developer: 'Virgin Games',
    players: '1 игрок',
    description:
      'Акробатическая 16-битная классика с ятаганом и яблоками. Рисованная вручную диснеевская анимация от художников оригинального мультфильма.',
    libretroName: 'Disney\'s Aladdin (USA)',
    aliases: ['Disney Aladdin', 'Аладдин'],
  },
  {
    title: 'The Lion King',
    platform: 'md',
    genre: 'Платформер',
    year: '1994',
    developer: 'Westwood Studios',
    players: '1 игрок',
    description:
      'Красочное 16-битное приключение львёнка Симбы: бегство от стада антилоп гну, беззаботная «Акуна Матата» и финальная схватка со Шрамом.',
    libretroName: 'Lion King, The (World)',
    aliases: ['Король Лев', 'Lion King'],
  },
  {
    title: 'Contra: Hard Corps',
    platform: 'md',
    genre: 'Боевик (Run & Gun)',
    year: '1994',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Один из самых зрелищных боевиков на Sega Mega Drive: четыре разных героя с уникальным арсеналом, ветвящийся сюжет, шесть концовок и гигантские боссы каждую минуту.',
    libretroName: 'Contra - Hard Corps (USA, Korea)',
    aliases: ['Probotector', 'Контра Хард Корпс'],
  },
  {
    title: 'Castlevania: Bloodlines',
    platform: 'md',
    genre: 'Экшен',
    year: '1994',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Эксклюзивная часть Castlevania на Mega Drive: Джон Моррис с кнутом и Эрик Лекард с копьём путешествуют по замкам Европы 1917 года.',
    libretroName: 'Castlevania - Bloodlines (USA)',
    aliases: ['Castlevania The New Generation'],
  },
  {
    title: 'Gunstar Heroes',
    platform: 'md',
    genre: 'Боевик (Run & Gun)',
    year: '1993',
    developer: 'Treasure',
    players: '1–2 игрока',
    description:
      'Дебютный шедевр студии Treasure: комбинируйте 4 вида оружия в 14 уникальных гибридов и крушите многосоставных боссов на сумасшедших скоростях.',
    libretroName: 'Gunstar Heroes (USA)',
  },
  {
    title: 'Shinobi III: Return of the Ninja Master',
    platform: 'md',
    genre: 'Экшен',
    year: '1993',
    developer: 'Sega',
    players: '1 игрок',
    description:
      'Джо Мусаси мчится на коне, рассекает волны на сёрфе с кунаями и использует магию ниндзюцу в самом динамичном экшене серии Shinobi.',
    libretroName: 'Shinobi III - Return of the Ninja Master (USA)',
    aliases: ['Shinobi 3'],
  },
  {
    title: 'Boogerman: A Pick and Flick Adventure',
    platform: 'md',
    genre: 'Платформер',
    year: '1994',
    developer: 'Interplay',
    players: '1 игрок',
    description:
      'Озорной пародийный платформер о супергерое Бугермене, защищающем Измерение Икс-Кремент с помощью козявок, отрыжки и реактивного полёта.',
    libretroName: 'Boogerman - A Pick and Flick Adventure (USA)',
    aliases: ['Бугермен'],
  },
  {
    title: 'Vectorman',
    platform: 'md',
    genre: 'Экшен',
    year: '1995',
    developer: 'BlueSky Software',
    players: '1 игрок',
    description:
      'Технологичный 3D-пререндеренный платформер про робота-уборщика, трансформирующегося в бур, бомбу и реактивный истребитель на планете Земля будущего.',
    libretroName: 'Vectorman (USA, Europe)',
  },
  {
    title: 'Road Rash II',
    platform: 'md',
    genre: 'Гонки',
    year: '1992',
    developer: 'Electronic Arts',
    players: '1–2 игрока',
    description:
      'Нелегальные уличные гонки на супербайках по трассам США: отбивайтесь цепями от соперников, уходите от полиции и покупайте новые мотоциклы с нитро.',
    libretroName: 'Road Rash II (USA, Europe)',
    aliases: ['Road Rash 2', 'Road Rash'],
  },
  {
    title: "Rock n' Roll Racing",
    platform: 'md',
    genre: 'Гонки',
    year: '1994',
    developer: 'Silicon & Synapse / Interplay',
    players: '1–2 игрока',
    description:
      'Изометрические боевые гонки по инопланетным планетам от будущей студии Blizzard под драйвовые риффы Black Sabbath, Deep Purple и Steppenwolf.',
    libretroName: "Rock n' Roll Racing (USA)",
    aliases: ['Rock and Roll Racing'],
  },
  {
    title: 'Dune: The Battle for Arrakis',
    platform: 'md',
    genre: 'Стратегия',
    year: '1993',
    developer: 'Westwood Studios',
    players: '1 игрок',
    description:
      'Пионер стратегий в реальном времени (RTS) на консоли: стройте базу на песках Дюны, добывайте спайс и командуйте армиями Атрейдесов, Ордосов или Харконненов.',
    libretroName: 'Dune - The Battle for Arrakis (USA)',
    aliases: ['Dune II', 'Dune 2', 'Дюна'],
  },
  {
    title: 'Zero Tolerance',
    platform: 'md',
    genre: 'Шутер',
    year: '1994',
    developer: 'Technopop',
    players: '1 игрок',
    description:
      'Полноценный 3D-шутер от первого лица для 16-битной Sega! Зачистите 40 этажей космической станции, небоскрёбов и подземелий от мутантов.',
    libretroName: 'Zero Tolerance (USA, Europe)',
  },
  {
    title: 'Desert Strike: Return to the Gulf',
    platform: 'md',
    genre: 'Экшен',
    year: '1992',
    developer: 'Electronic Arts',
    players: '1 игрок',
    description:
      'Изометрический вертолётный боевик на Apache AH-64: выполняйте тактические миссии, эвакуируйте заложников и следите за запасом топлива и ракет.',
    libretroName: 'Desert Strike - Return to the Gulf (USA, Europe)',
    aliases: ['Desert Strike'],
  },
  {
    title: 'Jungle Strike',
    platform: 'md',
    genre: 'Экшен',
    year: '1993',
    developer: 'Electronic Arts',
    players: '1 игрок',
    description:
      'Продолжение серии Strike с ночными миссиями и управлением сразу несколькими видами техники: вертолётом Comanche, судном на воздушной подушке и мотоциклом.',
    libretroName: 'Jungle Strike (USA, Europe)',
  },
  {
    title: 'Urban Strike',
    platform: 'md',
    genre: 'Экшен',
    year: '1994',
    developer: 'Electronic Arts',
    players: '1 игрок',
    description:
      'Битва против заговора в городах США, где помимо боевых полётов на вертолёте впервые добавлены пешие миссии внутри захваченных зданий.',
    libretroName: 'Urban Strike (USA, Europe)',
  },
  {
    title: 'Beyond Oasis',
    platform: 'md',
    genre: 'Экшен-приключения',
    year: '1994',
    developer: 'Ancient / Sega',
    players: '1 игрок',
    description:
      'Красочный приключенческий боевик (в Европе известен как The Story of Thor): принц Али призывает четырёх стихийных духов при помощи Золотого Браслета.',
    libretroName: 'Beyond Oasis (USA)',
    aliases: ['Story of Thor', 'The Story of Thor'],
  },
  {
    title: 'Phantasy Star IV: The End of the Millennium',
    platform: 'md',
    genre: 'Ролевая игра (RPG)',
    year: '1993',
    developer: 'Sega',
    players: '1 игрок',
    description:
      'Грандиозная космическая RPG с комиксными сюжетными вставками, системой макросов в пошаговых боях и глубокой историей системы Альгол.',
    libretroName: 'Phantasy Star IV (USA)',
    aliases: ['Phantasy Star 4'],
  },
  {
    title: 'Shining Force II',
    platform: 'md',
    genre: 'Стратегия',
    year: '1993',
    developer: 'Camelot / Sega',
    players: '1 игрок',
    description:
      'Образцовая пошаговая тактическая RPG: собирайте разношёрстный отряд героев, исследуйте города и переводите воинов в элитные классы.',
    libretroName: 'Shining Force II (USA)',
    aliases: ['Shining Force 2'],
  },
  {
    title: 'Ecco the Dolphin',
    platform: 'md',
    genre: 'Приключения',
    year: '1992',
    developer: 'Novotrade',
    players: '1 игрок',
    description:
      'Загадочное подводное приключение дельфина Экко, использующего эхолокацию для общения с морскими обитателями и поиска пропавшей стаи.',
    libretroName: 'Ecco the Dolphin (USA, Europe)',
  },
  {
    title: 'Altered Beast',
    platform: 'md',
    genre: 'Драки (Beat ’em up)',
    year: '1988',
    developer: 'Sega',
    players: '1–2 игрока',
    description:
      'Воскрешённый Зевсом римский центурион собирает сферы духа, чтобы превратиться в оборотня, дракона или медведя и спасти богиню Афину.',
    libretroName: 'Altered Beast (USA, Europe)',
  },
  {
    title: 'Toy Story',
    platform: 'md',
    genre: 'Платформер',
    year: '1996',
    developer: 'Traveller’s Tales',
    players: '1 игрок',
    description:
      'Технический прорыв на Mega Drive по мультфильму Pixar: 3D-анимация ковбоя Вуди, заезды на радиоуправляемой машинке и этап от первого лица в автомате с игрушками.',
    libretroName: 'Toy Story (USA)',
    aliases: ['История игрушек'],
  },
  {
    title: 'Tiny Toon Adventures: Buster’s Hidden Treasure',
    platform: 'md',
    genre: 'Платформер',
    year: '1993',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Скоростной 16-битный платформер про кролика Бастера с картой острова сокровищ, секретными маршрутами и помощью персонажей мультсериала.',
    libretroName: "Tiny Toon Adventures - Buster's Hidden Treasure (USA)",
  },

  // =========================================================================
  // SUPER NINTENDO (SNES / SUPER FAMICOM)
  // =========================================================================
  {
    title: 'Super Mario World',
    platform: 'snes',
    genre: 'Платформер',
    year: '1990',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Эталонный стартовый хит Super Nintendo: остров динозаврика Йоши, 96 секретных выходов на карте мира и крылатый плащ-перо для головокружительных полётов.',
    libretroName: 'Super Mario World (USA)',
  },
  {
    title: 'Super Mario World 2: Yoshi’s Island',
    platform: 'snes',
    genre: 'Платформер',
    year: '1995',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Волшебный платформер в стиле рисунков пастелью, где клан динозавриков Йоши доставляет малыша Марио к его брату Луиджи сквозь сказочные миры.',
    libretroName: "Super Mario World 2 - Yoshi's Island (USA)",
    aliases: ['Yoshis Island'],
  },
  {
    title: 'Super Mario All-Stars',
    platform: 'snes',
    genre: 'Сборник игр',
    year: '1993',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Полностью перерисованная в 16-битной графике с сохранениями классика 8-битного Марио: Super Mario Bros. 1, 2, 3 и японские The Lost Levels.',
    libretroName: 'Super Mario All-Stars (USA)',
  },
  {
    title: 'Super Mario Kart',
    platform: 'snes',
    genre: 'Гонки',
    year: '1992',
    developer: 'Nintendo',
    players: '1–2 игрока',
    description:
      'Родоначальник аркадных картингов с эффектом Mode 7: гонки с банановой кожурой, панцирями Купы и весёлым режимом Battle на двоих.',
    libretroName: 'Super Mario Kart (USA)',
  },
  {
    title: 'Donkey Kong Country',
    platform: 'snes',
    genre: 'Платформер',
    year: '1994',
    developer: 'Rare',
    players: '1–2 игрока',
    description:
      'Революционная 3D-графика от Rare: горилла Донки Конг и шимпанзе Дидди возвращают украденный запас бананов, катаясь на носорогах и вагонетках.',
    libretroName: 'Donkey Kong Country (USA)',
    aliases: ['DKC'],
  },
  {
    title: 'Donkey Kong Country 2: Diddy’s Kong Quest',
    platform: 'snes',
    genre: 'Платформер',
    year: '1995',
    developer: 'Rare',
    players: '1–2 игрока',
    description:
      'Дидди и Дикси Конг отправляются на Остров Крокодилов спасать похищенного Донки Конга. Ещё более глубокий геймплей и чарующий саундтрек.',
    libretroName: "Donkey Kong Country 2 - Diddy's Kong Quest (USA)",
    aliases: ['Donkey Kong Country 2'],
  },
  {
    title: 'Donkey Kong Country 3: Dixie Kong’s Double Trouble!',
    platform: 'snes',
    genre: 'Платформер',
    year: '1996',
    developer: 'Rare',
    players: '1–2 игрока',
    description:
      'Завершение трилогии с исследованием озёр Северного Кремисфера на катерах и удивительными по задумке уровнями.',
    libretroName: "Donkey Kong Country 3 - Dixie Kong's Double Trouble! (USA)",
    aliases: ['Donkey Kong Country 3'],
  },
  {
    title: 'The Legend of Zelda: A Link to the Past',
    platform: 'snes',
    genre: 'Экшен-приключения',
    year: '1991',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Один из величайших приключенческих экшенов всех времён: параллельные Светлый и Тёмный миры Хайрула, десятки загадок и 12 грандиозных подземелий.',
    libretroName: 'Legend of Zelda, The - A Link to the Past (USA)',
    aliases: ['Zelda A Link to the Past'],
  },
  {
    title: 'Super Metroid',
    platform: 'snes',
    genre: 'Экшен-приключения',
    year: '1994',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Законодатель жанра «метроидвания»: атмосфернейшее исследование подземных биомов планеты Зебес, карта мира, мощнейшие апгрейды и эпическая концовка.',
    libretroName: 'Super Metroid (Japan, USA)',
  },
  {
    title: 'Chrono Trigger',
    platform: 'snes',
    genre: 'Ролевая игра (RPG)',
    year: '1995',
    developer: 'Square',
    players: '1 игрок',
    description:
      'Культовая JRPG о путешествиях во времени от Древности до далёкого Будущего. Совместные атаки героев, отсутствие случайных боёв и более дюжины концовок.',
    libretroName: 'Chrono Trigger (USA)',
    aliases: ['Хроно Триггер'],
  },
  {
    title: 'Final Fantasy VI',
    platform: 'snes',
    genre: 'Ролевая игра (RPG)',
    year: '1994',
    developer: 'Square',
    players: '1 игрок',
    description:
      'Драматичная паропанк-эпопея (выходила в США как Final Fantasy III) с 14 героями, оперной сценой, магическими эсперами и незабываемым злодеем Кефкой.',
    libretroName: 'Final Fantasy III (USA)',
    aliases: ['Final Fantasy III', 'Final Fantasy 6', 'Final Fantasy 3'],
  },
  {
    title: 'Secret of Mana',
    platform: 'snes',
    genre: 'Ролевая игра (RPG)',
    year: '1993',
    developer: 'Square',
    players: '1–3 игрока',
    description:
      'Красочная ролевая игра в реальном времени с кольцевым меню, восемью стихийными духами и возможностью проходить всю кампанию вдвоём или втроём.',
    libretroName: 'Secret of Mana (USA)',
  },
  {
    title: 'EarthBound',
    platform: 'snes',
    genre: 'Ролевая игра (RPG)',
    year: '1994',
    developer: 'Ape / HAL Laboratory',
    players: '1 игрок',
    description:
      'Своеобразная современная RPG про мальчика Несса с бейсбольной битой, путешествующего по городкам в поисках восьми мелодий против инопланетного зла.',
    libretroName: 'EarthBound (USA)',
    aliases: ['Mother 2'],
  },
  {
    title: 'Super Castlevania IV',
    platform: 'snes',
    genre: 'Экшен',
    year: '1991',
    developer: 'Konami',
    players: '1 игрок',
    description:
      'Готическое переосмысление первой части с кнутом, бьющим во всех 8 направлениях, вращающимися комнатами Mode 7 и мистической музыкой.',
    libretroName: 'Super Castlevania IV (USA)',
    aliases: ['Super Castlevania 4'],
  },
  {
    title: 'Contra III: The Alien Wars',
    platform: 'snes',
    genre: 'Боевик (Run & Gun)',
    year: '1992',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Яростная 16-битная война против пришельцев: держите два вида оружия сразу, катайтесь на ракетах в полёте и взрывайте целые кварталы в кооперативе.',
    libretroName: 'Contra III - The Alien Wars (USA)',
    aliases: ['Contra 3', 'Super Probotector'],
  },
  {
    title: 'Mega Man X',
    platform: 'snes',
    genre: 'Экшен',
    year: '1993',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Новая эра Мегамена с рывками, прыжками от стен, частями скрытой брони и мрачной атмосферой восстания реплоидов Сигмы.',
    libretroName: 'Mega Man X (USA)',
    aliases: ['Rockman X'],
  },
  {
    title: 'Mega Man X2',
    platform: 'snes',
    genre: 'Экшен',
    year: '1994',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Сиквел на чипе Cx4 с двойным рывком в воздухе, поиском деталей Зеро и зрелищными дуэлями с охотниками за мавериками.',
    libretroName: 'Mega Man X2 (USA)',
    aliases: ['Rockman X2'],
  },
  {
    title: 'Mega Man X3',
    platform: 'snes',
    genre: 'Экшен',
    year: '1995',
    developer: 'Capcom',
    players: '1 игрок',
    description:
      'Икс впервые получает возможность вызывать в бой своего напарника Зеро с лазерной саблей и садиться в несколько моделей боевых роботов Ride Armor.',
    libretroName: 'Mega Man X3 (USA)',
    aliases: ['Rockman X3'],
  },
  {
    title: 'Street Fighter II Turbo',
    platform: 'snes',
    genre: 'Файтинг',
    year: '1993',
    developer: 'Capcom',
    players: '1–2 игрока',
    description:
      'Эталонный 2D-файтинг с ускоренным игровым процессом, 12 бойцами (включая четырёх боссов Шадалу) и новыми спецприёмами для каждого мастера.',
    libretroName: 'Street Fighter II Turbo (USA)',
    aliases: ['Street Fighter 2 Turbo', 'Street Fighter II'],
  },
  {
    title: 'Super Street Fighter II',
    platform: 'snes',
    genre: 'Файтинг',
    year: '1994',
    developer: 'Capcom',
    players: '1–2 игрока',
    description:
      'Расширенная версия с четырьмя новыми бойцами (Кэмми, Фей Лонг, Т. Хоук, Ди Джей), счётчиком серий комбо и обновлённой палитрой.',
    libretroName: 'Super Street Fighter II (USA)',
  },
  {
    title: 'Killer Instinct',
    platform: 'snes',
    genre: 'Файтинг',
    year: '1995',
    developer: 'Rare',
    players: '1–2 игрока',
    description:
      'Легендарный файтинг от Rare с длинными «ультра-комбо», динамической музыкой, системой Combo Breaker и харизматичными бойцами от Фулгора до Сабервульфа.',
    libretroName: 'Killer Instinct (USA)',
  },
  {
    title: 'Mortal Kombat II',
    platform: 'snes',
    genre: 'Файтинг',
    year: '1994',
    developer: 'Sculptured Software / Midway',
    players: '1–2 игрока',
    description:
      'Образцовый 16-битный порт второго Mortal Kombat на SNES с отличной палитрой, чистым звуком и полным набором классических Fatality.',
    libretroName: 'Mortal Kombat II (USA)',
    aliases: ['Mortal Kombat 2'],
  },
  {
    title: 'Ultimate Mortal Kombat 3',
    platform: 'snes',
    genre: 'Файтинг',
    year: '1996',
    developer: 'Avalanche / Williams',
    players: '1–2 игрока',
    description:
      'Самая насыщенная версия MK3 с расширенным списком ниндзя, комбо-цепочками, добиваниями Brutality и турнирным режимом.',
    libretroName: 'Ultimate Mortal Kombat 3 (USA)',
  },
  {
    title: 'Teenage Mutant Ninja Turtles IV: Turtles in Time',
    platform: 'snes',
    genre: 'Драки (Beat ’em up)',
    year: '1992',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Лучшая игра про Черепашек-ниндзя в стиле beat ’em up: путешествуйте от доисторических джунглей и пиратских галеонов до будущего 2100 года, бросая врагов прямо в экран.',
    libretroName: 'Teenage Mutant Ninja Turtles IV - Turtles in Time (USA)',
    aliases: ['TMNT 4', 'Turtles in Time'],
  },
  {
    title: 'Sunset Riders',
    platform: 'snes',
    genre: 'Боевик (Run & Gun)',
    year: '1993',
    developer: 'Konami',
    players: '1–2 игрока',
    description:
      'Весёлый вестерн-боевик на двоих про охотников за головами Дикого Запада: скачки на лошадях, погони по крышам поездов и перестрелки с главарями банд.',
    libretroName: 'Sunset Riders (USA)',
  },
  {
    title: 'Star Fox',
    platform: 'snes',
    genre: 'Скролл-шутер',
    year: '1993',
    developer: 'Nintendo / Argonaut',
    players: '1 игрок',
    description:
      'Первая полигональная 3D-игра на SNES на базе сопроцессора Super FX: эскадрилья звёздных истребителей Arwing защищает систему Лайлет от Андросса.',
    libretroName: 'Star Fox (USA)',
    aliases: ['Starwing'],
  },
  {
    title: 'F-Zero',
    platform: 'snes',
    genre: 'Гонки',
    year: '1990',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Сверхзвуковые футуристические гонки на антигравитационных болидах с эффектом вращающейся трассы Mode 7 и культовыми мелодиями Mute City.',
    libretroName: 'F-Zero (USA)',
  },
  {
    title: 'Super Punch-Out!!',
    platform: 'snes',
    genre: 'Спорт',
    year: '1994',
    developer: 'Nintendo',
    players: '1 игрок',
    description:
      'Красочный аркадный бокс с огромными детализированными соперниками, полупрозрачным силуэтом вашего бойца и супер-комбинациями нокаута.',
    libretroName: 'Super Punch-Out!! (USA)',
  },
  {
    title: 'Kirby Super Star',
    platform: 'snes',
    genre: 'Платформер',
    year: '1996',
    developer: 'HAL Laboratory',
    players: '1–2 игрока',
    description:
      'Сразу восемь разножанровых приключений Кирби в одном картридже! Сюжетные кампании, поиск сокровищ в Великой Пещере и напарник для второго игрока.',
    libretroName: 'Kirby Super Star (USA)',
    aliases: ['Kirby Fun Pak'],
  },
  {
    title: 'Super Bomberman',
    platform: 'snes',
    genre: 'Головоломка',
    year: '1993',
    developer: 'Hudson Soft',
    players: '1–4 игрока',
    description:
      'Классическая арена с бомбами на SNES: сюжетная кампания на двоих с огромными робо-боссами и азартный мультиплеерный режим Battle.',
    libretroName: 'Super Bomberman (USA)',
  },
  {
    title: 'Super Bomberman 2',
    platform: 'snes',
    genre: 'Головоломка',
    year: '1994',
    developer: 'Hudson Soft',
    players: '1–4 игрока',
    description:
      'Новая сюжетная история о Пятерке Злых Бомберов с ловушками на аренах и новыми бонусами: перчаткой для броска бомб и динозавриками.',
    libretroName: 'Super Bomberman 2 (USA)',
  },
  {
    title: 'Zombies Ate My Neighbors',
    platform: 'snes',
    genre: 'Экшен',
    year: '1993',
    developer: 'LucasArts',
    players: '1–2 игрока',
    description:
      'Ироничный кооперативный боевик в духе классических фильмов ужасов: спасайте соседей от зомби, мумий и гигантских младенцев с помощью водяных пистолетов.',
    libretroName: 'Zombies Ate My Neighbors (USA)',
  },
  {
    title: 'Flashback: The Quest for Identity',
    platform: 'snes',
    genre: 'Приключения',
    year: '1993',
    developer: 'Delphine Software',
    players: '1 игрок',
    description:
      'Кинематографический киберпанк-платформер с плавной анимацией: потерявший память Конрад Харт расследует заговор инопланетных морфов на Титане и Земле.',
    libretroName: 'Flashback - The Quest for Identity (USA)',
    aliases: ['Flashback'],
  },
  {
    title: 'Out of This World',
    platform: 'snes',
    genre: 'Приключения',
    year: '1992',
    developer: 'Delphine Software',
    players: '1 игрок',
    description:
      'Атмосферная векторная история физика Лестера Чайкина (Another World), перенесённого в суровый инопланетный мир. Побег из плена плечом к плечу с инопланетным другом.',
    libretroName: 'Out of This World (USA)',
    aliases: ['Another World'],
  },
  {
    title: 'Terranigma',
    platform: 'snes',
    genre: 'Ролевая игра (RPG)',
    year: '1995',
    developer: 'Quintet / Enix',
    players: '1 игрок',
    description:
      'Глубокая экшен-RPG о возрождении континентов, флоры, фауны и человеческой цивилизации с динамичной боевой системой.',
    libretroName: 'Terranigma (Europe)',
  },
  {
    title: 'Illusion of Gaia',
    platform: 'snes',
    genre: 'Ролевая игра (RPG)',
    year: '1993',
    developer: 'Quintet / Enix',
    players: '1 игрок',
    description:
      'Путешествие юного Уилла по древним чудесам Земли — от руин инков и египетских пирамид до Великой Китайской стены — с превращением в рыцарей Света и Тьмы.',
    libretroName: 'Illusion of Gaia (USA)',
    aliases: ['Illusion of Time'],
  },
  {
    title: 'Harvest Moon',
    platform: 'snes',
    genre: 'Симулятор',
    year: '1996',
    developer: 'Pack-In-Video / Natsume',
    players: '1 игрок',
    description:
      'Уютный фермерский симулятор жизни: расчищайте старую ферму, выращивайте урожай, ухаживайте за животными и подружитесь с жителями деревни.',
    libretroName: 'Harvest Moon (USA)',
  },
];

// Fast normalized lookup index built once at module load
interface IndexedBuiltin {
  entry: BuiltinCatalogEntry;
}

const builtinLookupMap = new Map<string, IndexedBuiltin>();

function registerBuiltinKey(platform: string, rawKey: string, entry: BuiltinCatalogEntry) {
  const norm = normalizeCanonicalTitle(rawKey);
  if (!norm) return;
  const fullKey = `${platform}:${norm}`;
  if (!builtinLookupMap.has(fullKey)) {
    builtinLookupMap.set(fullKey, { entry });
  }
}

for (const entry of RETRO_CATALOG_DB) {
  registerBuiltinKey(entry.platform, entry.title, entry);
  registerBuiltinKey(entry.platform, entry.libretroName, entry);
  if (entry.aliases) {
    for (const al of entry.aliases) {
      registerBuiltinKey(entry.platform, al, entry);
    }
  }
}

function getCandidateLookupKeys(platform: string, candidateText: string): string[] {
  const out: string[] = [];
  const norm = normalizeCanonicalTitle(candidateText);
  if (norm) {
    out.push(`${platform}:${norm}`);
    // Strip trailing subtitle after dash/colon for broader match (e.g. "Comix Zone - Revision A")
    const beforeDash = norm.split(/\s+(?:rev|ver|v\d+)\b/)[0]?.trim();
    if (beforeDash && beforeDash !== norm) {
      out.push(`${platform}:${beforeDash}`);
    }
  }
  return out;
}

export function lookupBuiltinCatalogInfo(params: {
  platform?: string;
  fileName?: string;
  title?: string;
  headerTitle?: string;
}): BuiltinCatalogEntry | null {
  const plat = (params.platform || '').trim().toLowerCase();
  const candidates = [params.title, params.fileName, params.headerTitle].filter(
    (v): v is string => Boolean(v && v.trim())
  );

  if (plat === 'nes' || plat === 'md' || plat === 'snes') {
    for (const c of candidates) {
      for (const k of getCandidateLookupKeys(plat, c)) {
        const hit = builtinLookupMap.get(k);
        if (hit) return hit.entry;
      }
    }
    return null;
  }

  // Fallback across NES/MD/SNES if platform unknown
  for (const p of ['nes', 'md', 'snes'] as const) {
    for (const c of candidates) {
      for (const k of getCandidateLookupKeys(p, c)) {
        const hit = builtinLookupMap.get(k);
        if (hit) return hit.entry;
      }
    }
  }
  return null;
}

function normalizeDisplayTitle(raw: string): string {
  return raw
    .replace(/\.(nes|zip|7z|unf|fc|fds|md|bin|gen|smd|sms|gg|sfc|smc|fig|swc|gb|gbc|gba)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSmartRussianCatalogFallback(params: {
  platform?: string;
  title?: string;
  fileName?: string;
  headerTitle?: string;
  region?: string;
  serialCode?: string;
  releaseYearHint?: string;
  mapperName?: string;
  sizeLabel?: string;
  crc32?: string;
}): CatalogBaselineResult {
  const plat = ((params.platform || 'nes').toLowerCase() as ConsolePlatformId) || 'nes';
  const platLabel = PLATFORMS[plat]?.shortLabel || 'Ретро-система';
  const fileOrTitle = params.title || params.fileName || 'Картридж';
  const tags = analyzeReleaseTags(`${params.fileName || ''} ${params.title || ''}`);
  const cleanTitle = normalizeDisplayTitle(params.title || params.headerTitle || params.fileName || 'Игра');

  const regionText =
    params.region ||
    (tags.isRussian
      ? 'Русский перевод'
      : tags.regionLabel === 'USA'
        ? 'США (NTSC)'
        : tags.regionLabel === 'Europe'
          ? 'Европа (PAL)'
          : tags.regionLabel === 'Japan'
            ? 'Япония (NTSC-J)'
            : tags.regionLabel === 'World'
              ? 'Мультирегион (World)'
              : '');

  const specParts: string[] = [];
  if (params.headerTitle && params.headerTitle.length >= 3) {
    specParts.push(`заголовок ROM: ${params.headerTitle}`);
  }
  if (params.mapperName && params.mapperName !== platLabel) {
    specParts.push(params.mapperName);
  }
  if (params.serialCode) {
    specParts.push(`код: ${params.serialCode}`);
  }
  if (regionText) {
    specParts.push(`регион: ${regionText}`);
  }
  if (params.sizeLabel) {
    specParts.push(`объём: ${params.sizeLabel}`);
  }
  if (params.crc32) {
    specParts.push(`CRC32: ${params.crc32}`);
  }

  const genre = tags.isRussian ? 'Русский перевод' : platLabel;
  const year =
    params.releaseYearHint ||
    (tags.isRussian ? 'Перевод RU' : tags.regionLabel || '');
  const developer =
    params.serialCode && plat === 'md'
      ? `Sega (${params.serialCode})`
      : '';

  return {
    matchedBuiltin: false,
    canonicalTitle: normalizeDisplayTitle(fileOrTitle),
    genre,
    year,
    developer,
    players: '1–2 игрока',
    description: '',
  };
}

export function resolveCatalogBaseline(params: {
  platform?: string;
  fileName?: string;
  title?: string;
  headerTitle?: string;
  region?: string;
  serialCode?: string;
  releaseYearHint?: string;
  mapperName?: string;
  sizeLabel?: string;
  crc32?: string;
}): CatalogBaselineResult {
  const builtin = lookupBuiltinCatalogInfo({
    platform: params.platform,
    fileName: params.fileName,
    title: params.title,
    headerTitle: params.headerTitle,
  });

  if (builtin) {
    const tags = analyzeReleaseTags(`${params.fileName || ''} ${params.title || ''}`);
    return {
      matchedBuiltin: true,
      canonicalTitle: builtin.title,
      libretroName: builtin.libretroName,
      genre: builtin.genre,
      year: builtin.year,
      developer: builtin.developer,
      players: builtin.players,
      description: `${builtin.description}${tags.isRussian ? ' Версия с русским переводом.' : ''}`,
    };
  }

  return buildSmartRussianCatalogFallback(params);
}

export function isWeakCatalogDescription(desc?: string): boolean {
  if (!desc) return true;
  const trimmed = desc.trim();
  if (trimmed.length < 35) return true;
  const d = trimmed.toLowerCase();
  return (
    d.includes('образ картриджа') ||
    d.includes('характеристики образа') ||
    d.includes('русская локализация игры') ||
    d.includes('полностью готов к запуску') ||
    d.includes('для игровой системы') ||
    d.includes('нажмите «запуск»') ||
    d.includes('нажмите «обновить инфо') ||
    d.includes('локальный/сетевой файл') ||
    d.includes('локальный картридж') ||
    d.includes('сетевой картридж') ||
    d.includes('файл из выбранной папки') ||
    d.includes('файл на устройстве:') ||
    d.includes('описания для этой игры ещё нет') ||
    d.includes('запись базы данных') ||
    d.includes('запись dat-каталога') ||
    d.includes('запись импортирована из json-каталога') ||
    d.includes('автоматической загрузки rom') ||
    d.includes('прямой запуск в 1 клик') ||
    d.includes('готов к запуску') ||
    d.includes('готова к запуску с сохранениями') ||
    d.includes('готова к мгновенному запуску')
  );
}
