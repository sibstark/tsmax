export const Screen = {
  BACKGROUND: 1,
  CONTACTS: 100,
  CHATS: 150,
  SEARCH: 151,
  CALLS: 300,
  CHAT: 350,
  SETTINGS: 450,
  MINIAPP: 500,
} as const;
export type Screen = (typeof Screen)[keyof typeof Screen];

export interface RandomSource {
  random(): number;
}

export interface RouteProfile {
  steps: number;
  minPause: number;
  maxPause: number;
  longPauseChance: number;
  minLongPause: number;
  maxLongPause: number;
  backChance: number;
}

interface ScreenTransition {
  screen: Screen;
  weight: number;
}

export const mainTabParams = { source_type: 5, source_id: 1, tab_config: 2 } as const;

export const defaultProfiles: Readonly<Record<string, RouteProfile>> = {
  quick: {
    steps: 2,
    minPause: 35,
    maxPause: 95,
    longPauseChance: 0.05,
    minLongPause: 180,
    maxLongPause: 420,
    backChance: 0.3,
  },
  browse: {
    steps: 4,
    minPause: 70,
    maxPause: 210,
    longPauseChance: 0.12,
    minLongPause: 240,
    maxLongPause: 720,
    backChance: 0.22,
  },
  read: {
    steps: 3,
    minPause: 140,
    maxPause: 360,
    longPauseChance: 0.25,
    minLongPause: 420,
    maxLongPause: 1200,
    backChance: 0.18,
  },
};

const graph: Readonly<Record<Screen, readonly ScreenTransition[]>> = {
  [Screen.BACKGROUND]: [
    { screen: Screen.CHATS, weight: 10 },
    { screen: Screen.SETTINGS, weight: 1 },
  ],
  [Screen.CHATS]: [
    { screen: Screen.CHAT, weight: 7 },
    { screen: Screen.CONTACTS, weight: 2 },
    { screen: Screen.SEARCH, weight: 2 },
    { screen: Screen.CALLS, weight: 1 },
    { screen: Screen.SETTINGS, weight: 1 },
    { screen: Screen.CHATS, weight: 2 },
  ],
  [Screen.CHAT]: [
    { screen: Screen.CHATS, weight: 8 },
    { screen: Screen.CHAT, weight: 2 },
    { screen: Screen.SETTINGS, weight: 1 },
  ],
  [Screen.CONTACTS]: [
    { screen: Screen.CHATS, weight: 6 },
    { screen: Screen.CHAT, weight: 2 },
    { screen: Screen.SEARCH, weight: 1 },
  ],
  [Screen.SEARCH]: [
    { screen: Screen.CHATS, weight: 5 },
    { screen: Screen.CHAT, weight: 3 },
    { screen: Screen.CONTACTS, weight: 1 },
  ],
  [Screen.CALLS]: [
    { screen: Screen.CHATS, weight: 5 },
    { screen: Screen.CONTACTS, weight: 2 },
    { screen: Screen.SETTINGS, weight: 2 },
  ],
  [Screen.SETTINGS]: [
    { screen: Screen.CHATS, weight: 7 },
    { screen: Screen.CONTACTS, weight: 2 },
    { screen: Screen.CALLS, weight: 2 },
    { screen: Screen.MINIAPP, weight: 1 },
  ],
  [Screen.MINIAPP]: [
    { screen: Screen.SETTINGS, weight: 3 },
    { screen: Screen.CHATS, weight: 6 },
  ],
};

export class NavigationPlanner {
  currentScreen: Screen = Screen.BACKGROUND;
  readonly history: Screen[] = [];

  constructor(private readonly random: RandomSource = Math) {}

  newProfile(): RouteProfile {
    const profiles = Object.values(defaultProfiles);
    return profiles[Math.floor(this.random.random() * profiles.length)] as RouteProfile;
  }

  pause(profile: RouteProfile): number {
    const long = this.random.random() < profile.longPauseChance;
    return this.between(
      long ? profile.minLongPause : profile.minPause,
      long ? profile.maxLongPause : profile.maxPause,
    );
  }

  nextScreen(profile: RouteProfile): Screen {
    if (this.history.length > 0 && this.random.random() < profile.backChance) {
      this.currentScreen = this.history.pop() as Screen;
      return this.currentScreen;
    }
    const transitions = graph[this.currentScreen];
    const total = transitions.reduce((sum, item) => sum + item.weight, 0);
    let point = Math.floor(this.random.random() * total) + 1;
    let selected = transitions[transitions.length - 1] as ScreenTransition;
    for (const transition of transitions) {
      point -= transition.weight;
      if (point <= 0) {
        selected = transition;
        break;
      }
    }
    if (selected.screen !== this.currentScreen) {
      this.history.push(this.currentScreen);
      if (this.history.length > 4) this.history.shift();
    }
    this.currentScreen = selected.screen;
    return selected.screen;
  }

  resetToBackground(): void {
    this.currentScreen = Screen.BACKGROUND;
    this.history.length = 0;
  }

  private between(minimum: number, maximum: number): number {
    return minimum + this.random.random() * (maximum - minimum);
  }
}
