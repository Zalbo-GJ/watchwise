import '@testing-library/jest-dom';

// swiper ships ESM-only entry points that Jest (CRA 5) cannot resolve.
jest.mock("swiper/react", () => ({
  Swiper: ({ children }) => <div>{children}</div>,
  SwiperSlide: ({ children }) => <div>{children}</div>,
}));
jest.mock("swiper", () => ({ __esModule: true, default: { use: () => {} },
  Autoplay: {},
  Navigation: {},
  Pagination: {},
  Scrollbar: {},
  A11y: {},
  EffectFade: {},
}));
jest.mock("swiper/css", () => ({}), { virtual: true });
jest.mock("swiper/css/navigation", () => ({}), { virtual: true });
jest.mock("swiper/css/pagination", () => ({}), { virtual: true });
jest.mock("swiper/css/scrollbar", () => ({}), { virtual: true });
jest.mock("swiper/css/autoplay", () => ({}), { virtual: true });
jest.mock("swiper/css/effect-fade", () => ({}), { virtual: true });
window.scrollTo = () => {};
