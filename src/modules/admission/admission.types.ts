import { AdmitRequestDto } from "./dto/admit-request.dto";

export interface AdmissionController {
  validate(input: { request: AdmitRequestDto; rawBodySize: number }): void;
}
