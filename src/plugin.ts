import streamDeck from '@elgato/streamdeck';

import { NextDeparture } from './actions/next-departure';

// "trace" logs every message between Stream Deck and the plugin; keep it at "info" normally.
streamDeck.logger.setLevel('info');

streamDeck.actions.registerAction(new NextDeparture());

streamDeck.connect();
