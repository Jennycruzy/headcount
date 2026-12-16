import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';

const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
setGlobalTheme({ colorMode: theme, light: 'light', dark: 'dark', spacing: 'spacing', typography: 'typography' }).then(() => import('../src/main'));
