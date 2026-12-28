import type { InnRoomDeps } from "@waldo/api";
import {
  createRoom,
  createRoomType,
  getInnSettings,
  listRooms,
  listRoomTypes,
  removeRoom,
  updateInnSettings,
  updateRoom,
  updateRoomType,
} from "@waldo/core/inn";
import { contextFor } from "@/server/context";

/** Room types, rooms and the inn settings (FEATURE-0602), wired from `@waldo/core/inn`. */
export const rooms: InnRoomDeps = {
  listRoomTypes: (actor) => listRoomTypes(contextFor(actor)),
  createRoomType: (actor, input, headers) => createRoomType(contextFor(actor, headers), input),
  updateRoomType: (actor, id, input, headers) =>
    updateRoomType(contextFor(actor, headers), id, input),
  listRooms: (actor) => listRooms(contextFor(actor)),
  createRoom: (actor, input, headers) => createRoom(contextFor(actor, headers), input),
  updateRoom: (actor, id, input, headers) => updateRoom(contextFor(actor, headers), id, input),
  removeRoom: (actor, id, input, headers) => removeRoom(contextFor(actor, headers), id, input),
  getSettings: (actor) => getInnSettings(contextFor(actor)),
  updateSettings: (actor, input, headers) => updateInnSettings(contextFor(actor, headers), input),
};
