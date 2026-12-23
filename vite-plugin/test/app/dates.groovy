import java.time.LocalDate

def due(int year, int month, int day) {
    LocalDate.of(year, month, day).format('d MMMM yyyy')
}
