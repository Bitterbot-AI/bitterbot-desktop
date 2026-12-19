import { beforeEach, vi } from "vitest";
import { resetUnsupportedMethodsForTests, useCirclesStore } from "../../stores/circles-store";
import { requestMock } from "./circles-view.fixtures";
const gwState = { request: requestMock, status: "connected", subscribe: () => () => {} };

vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: Object.assign((selector: (s: unknown) => unknown) => selector(gwState), {
    getState: () => gwState,
  }),
}));

beforeEach(() => {
  resetUnsupportedMethodsForTests();
  requestMock.mockReset();
  useCirclesStore.setState({
    status: null,
    circles: [],
    activeCircleId: null,
    messagesByCircle: {},
    readSyncByCircle: {},
    readFrontierByCircle: {},
    composerByCircle: {},
    privateNotes: {},
    sourceTarget: undefined,
    reviewTarget: undefined,
    focusCardId: null,
    assistantByCircle: {},
    cardsByCircle: {},
    draftsByCircle: {},
    outboundByCircle: {},
    loading: true,
    notice: null,
  });
});
